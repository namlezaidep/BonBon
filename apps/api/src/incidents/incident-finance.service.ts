import {BadRequestException, ConflictException, ForbiddenException, Inject, Injectable} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import type {Actor} from '../auth/access.guard';
import {PrismaService} from '../database/prisma.module';
import {DepositDeductionsService} from '../deposit-deductions/deposit-deductions.service';
import {isUniqueViolation} from '../providers/provider-common';
import {EVIDENCE_STORAGE, type EvidenceStorage} from './evidence-storage';
import {IncidentAccess} from './incident-access';
import type {CostRecordDto, IncidentDeductionDto} from './incident.dto';
import {loadRecovery} from './incident-recovery';
import {deductionShareableKinds, reconcileRecovery, recoveryKinds} from './incident-state';

const closed = ['CLOSED', 'CANCELLED'];

@Injectable()
export class IncidentFinanceService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: IncidentAccess,
    private readonly deductions: DepositDeductionsService,
    @Inject(EVIDENCE_STORAGE) private readonly storage: EvidenceStorage,
  ) {}

  async recordCost(actor: Actor, incidentId: string, body: CostRecordDto, correlationId: string) {
    const recovery = (recoveryKinds as readonly string[]).includes(body.kind);
    try {
      return await this.db.$transaction(async (tx) => {
        const {incident, role} = await this.access.lock(tx, actor, incidentId);
        // Money actually recovered is recorded by FINANCE; costs by the provider's managers, staff or FINANCE.
        const allowed = recovery ? role === 'FINANCE'
          : role === 'STAFF' || role === 'FINANCE' || (role === 'PROVIDER' && await this.access.providerCan(tx, actor, incident, 'incident:manage'));
        if (!allowed) throw new ForbiddenException();
        if (closed.includes(incident.status)) throw new ConflictException();
        const documentKind = ['REPAIR_ESTIMATE', 'REPAIR_INVOICE'].includes(body.kind) ? body.kind : undefined;
        if (!await tx.caseEvidence.findFirst({where: {id: body.evidenceId, incidentId, kind: documentKind}, select: {id: true}})) {
          throw new BadRequestException();
        }
        const rows = await tx.incidentCostRecord.findMany({where: {incidentId}});
        const replaced = new Set(rows.map((row) => row.supersedesId));
        const previous = body.supersedesId ? rows.find((row) => row.id === body.supersedesId) : undefined;
        if (body.supersedesId && (!previous || previous.kind !== body.kind || replaced.has(previous.id))) throw new BadRequestException();
        // The same document cannot be counted twice.
        if (rows.some((row) => row.evidenceId === body.evidenceId && row.kind === body.kind && !replaced.has(row.id) && row.id !== previous?.id)) {
          throw new ConflictException();
        }
        if (body.ledgerTransactionId && (!recovery || !incident.bookingId || !await tx.financeLedgerTransaction.findFirst({
          where: {id: body.ledgerTransactionId, bookingId: incident.bookingId}, select: {id: true},
        }))) throw new BadRequestException();
        const id = randomUUID();
        const input = await loadRecovery(tx, incidentId);
        const after = reconcileRecovery({...input, costs: [
          ...input.costs, {id, kind: body.kind, amount: BigInt(body.amount), supersedesId: body.supersedesId ?? null},
        ]});
        if (recovery && after.overCommitted) throw new ConflictException();
        const saved = await tx.incidentCostRecord.create({data: {
          id, incidentId, kind: body.kind, amount: body.amount, description: body.description, evidenceId: body.evidenceId,
          ledgerTransactionId: body.ledgerTransactionId, supersedesId: body.supersedesId, recordedBy: actor.accountId,
        }});
        await this.access.record(tx, {
          incidentId, action: recovery ? 'RECOVERY_RECORDED' : 'COST_RECORDED', actorId: actor.accountId, role, audience: 'PROVIDER', correlationId,
          detail: {costId: id, kind: body.kind, amount: body.amount, evidenceId: body.evidenceId, supersedesId: body.supersedesId ?? null},
        });
        return {...saved, amount: saved.amount.toString()};
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  async financials(actor: Actor, incidentId: string) {
    const {incident, role} = await this.access.find(actor, incidentId);
    if (role === 'CUSTOMER') throw new ForbiddenException();
    const internal = role !== 'PROVIDER';
    const [input, costs, deductions, unlinked, ledger] = await Promise.all([
      loadRecovery(this.db, incidentId),
      this.db.incidentCostRecord.findMany({where: {incidentId}, orderBy: {createdAt: 'desc'}}),
      this.db.depositDeduction.findMany({where: {incidentId}, orderBy: {createdAt: 'desc'},
        select: {id: true, deductionCode: true, status: true, proposedAmount: true, approvedAmount: true}}),
      // Shown so a person can spot the same damage filed outside this case.
      incident.bookingId ? this.db.depositDeduction.count({where: {bookingId: incident.bookingId, incidentId: null, status: {not: 'REJECTED'}}}) : 0,
      internal && incident.bookingId ? this.db.financeLedgerTransaction.findMany({
        where: {bookingId: incident.bookingId}, orderBy: {postedAt: 'desc'}, take: 100, select: {id: true, sourceType: true, description: true, postedAt: true},
      }) : [],
    ]);
    const replaced = new Set(costs.map((row) => row.supersedesId));
    const summary = Object.fromEntries(Object.entries(reconcileRecovery(input)).map(([key, value]) => [key, typeof value === 'bigint' ? value.toString() : value]));
    return {
      viewerRole: role, incidentId, currency: 'VND', summary,
      costs: costs.map(({recordedBy: _by, ...row}) => ({...row, amount: row.amount.toString(), active: !replaced.has(row.id)})),
      deductions: deductions.map((row) => ({...row, proposedAmount: row.proposedAmount.toString(), approvedAmount: row.approvedAmount?.toString() ?? null})),
      unlinkedDeductions: unlinked, ledgerTransactions: ledger,
      financialHold: 'OWNER_APPROVAL_REQUIRED',
      notice: 'Số liệu theo dõi hồ sơ. Không tạo doanh thu, khoản phải thu, giữ tiền hay giải ngân.',
    };
  }

  /** Opens a DRAFT in the existing deduction workflow. Submission, review, the customer's dispute right and refunds stay there. */
  async proposeDeduction(actor: Actor, incidentId: string, body: IncidentDeductionDto, correlationId: string) {
    const {incident, role} = await this.access.find(actor, incidentId);
    if (role !== 'PROVIDER' || !await this.access.providerCan(this.db, actor, incident, 'incident:manage')) throw new ForbiddenException();
    const ids = [...new Set(body.evidenceIds)];
    if (!incident.bookingId || !ids.length) throw new BadRequestException();
    return this.deductions.createProposal(actor, {bookingId: incident.bookingId, proposedAmount: body.proposedAmount, reason: body.reason}, correlationId, {
      incidentId,
      prepare: async (tx) => {
        const {incident: current} = await this.access.lock(tx, actor, incidentId);
        if (['REPORTED', ...closed].includes(current.status)) throw new ConflictException();
      },
      attach: async (tx, deductionId) => {
        const files = await tx.caseEvidence.findMany({where: {id: {in: ids}, incidentId}});
        if (files.length !== ids.length || files.some((file) => !deductionShareableKinds.includes(file.kind))) throw new BadRequestException();
        for (const file of files) {
          await tx.depositDeductionEvidence.create({data: {
            id: randomUUID(), deductionId, uploadedBy: actor.accountId, kind: file.kind.endsWith('PHOTO') ? 'DAMAGE_PHOTO' : 'INSPECTION_NOTE',
            label: file.label, mimeType: file.mimeType, sizeBytes: file.sizeBytes, sha256: file.sha256, content: new Uint8Array(await this.storage.get(tx, file.storageKey)),
          }});
        }
        await this.access.record(tx, {
          incidentId, action: 'DEDUCTION_PROPOSED', actorId: actor.accountId, role, audience: 'PROVIDER', reason: body.reason, correlationId,
          detail: {deductionId, proposedAmount: body.proposedAmount, evidenceIds: ids},
        });
      },
    });
  }
}
