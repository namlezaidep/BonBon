import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import type {Actor} from '../auth/access.guard';
import {AuditService} from '../audit/audit.module';
import {bookingTime} from '../bookings/booking-clock';
import {PrismaService} from '../database/prisma.module';
import {FinanceLedgerService} from '../finance/finance-ledger.service';
import {RolesService} from '../roles/roles.module';
import type {AdjustFeeDto, CreateFeePolicyDto, RecognizeFeeDto} from './platform-fee.dto';
import {
  canActivateFeePolicy,
  canRecognizePlatformFee,
  computeFeeAdjustment,
  computePlatformFee,
} from './platform-fee-state';

@Injectable()
export class PlatformFeesService {
  constructor(
    private readonly db: PrismaService,
    private readonly roles: RolesService,
    private readonly audit: AuditService,
    private readonly ledger: FinanceLedgerService,
  ) {}

  private async requireInternalRead(actor: Actor) {
    const roles = await this.roles.globalRoles(actor.accountId);
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (!isIc && !roles.includes('FINANCE') && !roles.includes('ADMIN') && !roles.includes('STAFF')) {
      throw new ForbiddenException();
    }
    return {roles, isIc};
  }

  private async requirePolicyManager(actor: Actor) {
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (isIc) throw new ForbiddenException();
    const roles = await this.roles.globalRoles(actor.accountId);
    if (!roles.includes('ADMIN') && !roles.includes('FINANCE')) {
      throw new ForbiddenException();
    }
    return roles;
  }

  async createPolicyDraft(actor: Actor, body: CreateFeePolicyDto, correlationId: string) {
    await this.requirePolicyManager(actor);
    const latest = await this.db.platformFeePolicyVersion.findFirst({
      where: {code: body.code},
      orderBy: {version: 'desc'},
    });
    const created = await this.db.platformFeePolicyVersion.create({
      data: {
        id: randomUUID(),
        code: body.code,
        version: (latest?.version ?? 0) + 1,
        feeRateBps: body.feeRateBps,
        applicableProviderTypes: ['C2C', 'B2C'], // Uniform rate per B1.22
        effectiveFrom: body.effectiveFrom ? new Date(body.effectiveFrom) : null,
        effectiveTo: body.effectiveTo ? new Date(body.effectiveTo) : null,
        status: 'DRAFT',
        approvalStatus: 'OWNER_APPROVAL_REQUIRED',
        description: body.description,
        createdBy: actor.accountId,
      },
    });
    await this.audit.record(this.db, {
      actorId: actor.accountId,
      correlationId,
      resourceType: 'platform_fee_policy_version',
      resourceId: created.id,
      action: 'FEE_POLICY_DRAFT_CREATED',
      detail: {code: created.code, version: created.version, feeRateBps: created.feeRateBps},
    });
    return created;
  }

  async approveAndActivatePolicy(actor: Actor, policyId: string, correlationId: string) {
    const isIc = await this.roles.isInternalControl(actor.accountId);
    const roles = await this.roles.globalRoles(actor.accountId);
    if (isIc || !roles.includes('ADMIN')) throw new ForbiddenException();

    return this.db.$transaction(async (tx) => {
      const policy = await tx.platformFeePolicyVersion.findUnique({where: {id: policyId}});
      if (!policy) throw new NotFoundException();
      if (policy.status === 'RETIRED') throw new ConflictException();
      const {now} = await bookingTime(tx);
      const updated = await tx.platformFeePolicyVersion.update({
        where: {id: policyId},
        data: {
          status: 'ACTIVE',
          approvalStatus: 'APPROVED',
          approvedBy: actor.accountId,
          approvedAt: now,
          activatedAt: now,
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'platform_fee_policy_version',
        resourceId: policyId,
        action: 'FEE_POLICY_ACTIVATED',
        detail: {code: updated.code, version: updated.version, feeRateBps: updated.feeRateBps},
      });
      return updated;
    });
  }

  async listPolicies(actor: Actor) {
    await this.requireInternalRead(actor);
    return {
      items: await this.db.platformFeePolicyVersion.findMany({
        orderBy: [{code: 'asc'}, {version: 'desc'}],
      }),
    };
  }

  /** The HTTP route. recognizeForCompletion itself also runs for the provider who completes a trip, so it cannot check the role. */
  async recognizeByFinance(actor: Actor, body: RecognizeFeeDto, correlationId: string) {
    await this.requirePolicyManager(actor); // same people: FINANCE or ADMIN, never Internal Control
    return this.recognizeForCompletion(actor, body, correlationId);
  }

  /**
   * B1.24: Recognizes platform fee strictly ONLY when trip is validly COMPLETED.
   * Excludes deposit amounts entirely!
   */
  async recognizeForCompletion(
    actor: Actor | null,
    input: {bookingId: string; completionEventRef: string; policyVersionId?: string},
    correlationId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM booking WHERE id=${input.bookingId}::uuid FOR UPDATE`;
      const booking = await tx.booking.findUnique({
        where: {id: input.bookingId},
        include: {
          provider: true,
          price: true,
          platformFeeSnapshot: true,
          payments: {where: {status: 'SUCCEEDED'}, include: {allocations: true}, take: 1},
        },
      });
      if (!booking) throw new NotFoundException();
      if (booking.platformFeeSnapshot) {
        return this.formatSnapshot(booking.platformFeeSnapshot);
      }
      if (!canRecognizePlatformFee(booking.status)) {
        throw new ConflictException();
      }
      const payment = booking.payments[0];
      const rentAlloc = payment?.allocations.find((a) => a.componentType === 'RENTAL_FEE');
      if (!payment || !rentAlloc || rentAlloc.status !== 'SUCCEEDED') {
        throw new ConflictException();
      }

      const policy = input.policyVersionId
        ? await tx.platformFeePolicyVersion.findUnique({where: {id: input.policyVersionId}})
        : await tx.platformFeePolicyVersion.findFirst({
            where: {status: 'ACTIVE', approvalStatus: 'APPROVED'},
            orderBy: {activatedAt: 'desc'},
          });

      if (!policy || !canActivateFeePolicy(policy)) {
        throw new ConflictException(); // OWNER_APPROVAL_REQUIRED: no active approved fee policy!
      }

      const {now} = await bookingTime(tx);
      const calc = computePlatformFee({
        grossEligibleRentalRaw: rentAlloc.paidAmount.toString(),
        adjustmentRaw: 0n,
        feeRateBps: policy.feeRateBps,
      });

      const snapshot = await tx.platformFeeSnapshot.create({
        data: {
          id: randomUUID(),
          bookingId: booking.id,
          providerId: booking.providerId,
          providerType: booking.provider.type,
          policyVersionId: policy.id,
          grossEligibleRentalAmount: calc.grossEligibleRentalAmount.toString(),
          adjustmentAmount: '0',
          netEligibleRentalAmount: calc.netEligibleRentalAmount.toString(),
          feeRateBps: policy.feeRateBps,
          feeAmount: calc.feeAmount.toString(),
          currency: 'VND',
          completionEventRef: input.completionEventRef,
          recognizedAt: now,
        },
      });

      const providerPayable = calc.netEligibleRentalAmount - calc.feeAmount;
      const entries = [
        {accountCode: 'RENTAL_SETTLEMENT', direction: 'DEBIT' as const, amount: calc.netEligibleRentalAmount, memo: 'Trip completed rental recognition'},
        ...(calc.feeAmount > 0n
          ? [{accountCode: 'PLATFORM_FEE_REVENUE', direction: 'CREDIT' as const, amount: calc.feeAmount, memo: `Platform fee ${policy.feeRateBps} bps`}]
          : []),
        ...(providerPayable > 0n
          ? [{accountCode: 'PROVIDER_PAYABLE', direction: 'CREDIT' as const, amount: providerPayable, memo: 'Net payable to provider'}]
          : []),
      ];
      await this.ledger.postTransaction(tx, {
        idempotencyKey: `fee-recognition:${booking.id}`,
        sourceType: 'PLATFORM_FEE_SNAPSHOT',
        sourceId: snapshot.id,
        bookingId: booking.id,
        description: `Ghi nhận phí nền tảng cho booking ${booking.code}`,
        actorId: actor?.accountId,
        correlationId,
        entries,
      });

      await this.audit.record(tx, {
        actorId: actor?.accountId,
        correlationId,
        resourceType: 'platform_fee_snapshot',
        resourceId: snapshot.id,
        action: 'PLATFORM_FEE_RECOGNIZED',
        detail: {
          bookingId: booking.id,
          feeRateBps: policy.feeRateBps,
          feeAmount: calc.feeAmount.toString(),
          providerPayable: providerPayable.toString(),
        },
      });
      return this.formatSnapshot(snapshot);
    });
  }

  /**
   * B1.25: Post-completion refund creates a separate immutable fee adjustment ledger entry.
   */
  async createAdjustmentForRefund(
    actor: Actor,
    snapshotId: string,
    body: AdjustFeeDto,
    correlationId: string,
  ) {
    const isIc = await this.roles.isInternalControl(actor.accountId);
    const roles = await this.roles.globalRoles(actor.accountId);
    if (isIc || (!roles.includes('FINANCE') && !roles.includes('ADMIN'))) {
      throw new ForbiddenException();
    }

    return this.db.$transaction(async (tx) => {
      const snapshot = await tx.platformFeeSnapshot.findUnique({where: {id: snapshotId}});
      if (!snapshot) throw new NotFoundException();

      const existing = await tx.platformFeeAdjustment.findUnique({
        where: {snapshotId_refundId: {snapshotId, refundId: body.refundId}},
      });
      if (existing) return existing;

      const refund = await tx.refund.findUnique({where: {id: body.refundId}});
      if (!refund || refund.bookingId !== snapshot.bookingId) throw new BadRequestException();
      if (BigInt(body.refundedRentalAmount) > BigInt(refund.amount.toString())) throw new ConflictException();

      const adjustmentFeeAmount = computeFeeAdjustment(body.refundedRentalAmount, snapshot.feeRateBps);
      const adj = await tx.platformFeeAdjustment.create({
        data: {
          id: randomUUID(),
          snapshotId,
          refundId: body.refundId,
          refundedRentalAmount: body.refundedRentalAmount,
          feeRateBps: snapshot.feeRateBps,
          adjustmentFeeAmount: adjustmentFeeAmount.toString(),
          currency: 'VND',
          reason: body.reason,
          actorId: actor.accountId,
        },
      });

      if (adjustmentFeeAmount > 0n) {
        await this.ledger.postTransaction(tx, {
          idempotencyKey: `fee-adjustment:${snapshotId}:${body.refundId}`,
          sourceType: 'PLATFORM_FEE_ADJUSTMENT',
          sourceId: adj.id,
          bookingId: snapshot.bookingId,
          description: `Điều chỉnh giảm phí nền tảng do hoàn tiền ${refund.refundCode}`,
          actorId: actor.accountId,
          correlationId,
          entries: [
            {accountCode: 'FEE_ADJUSTMENT_CONTRA', direction: 'DEBIT', amount: adjustmentFeeAmount, memo: 'Fee reversal'},
            {accountCode: 'REFUND_PAYABLE', direction: 'CREDIT', amount: adjustmentFeeAmount, memo: 'Reversal linked to refund'},
          ],
        });
      }

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'platform_fee_adjustment',
        resourceId: adj.id,
        action: 'PLATFORM_FEE_ADJUSTED',
        detail: {
          snapshotId,
          refundId: body.refundId,
          refundedRentalAmount: body.refundedRentalAmount,
          adjustmentFeeAmount: adjustmentFeeAmount.toString(),
        },
      });
      return {
        ...adj,
        refundedRentalAmount: adj.refundedRentalAmount.toString(),
        adjustmentFeeAmount: adj.adjustmentFeeAmount.toString(),
      };
    });
  }

  async listSnapshots(actor: Actor) {
    await this.requireInternalRead(actor);
    const rows = await this.db.platformFeeSnapshot.findMany({
      orderBy: {recognizedAt: 'desc'},
      take: 50,
      include: {
        booking: {select: {code: true, status: true}},
        policyVersion: {select: {code: true, version: true}},
        adjustments: true,
      },
    });
    return {
      items: rows.map((r) => ({
        ...this.formatSnapshot(r),
        bookingCode: r.booking.code,
        bookingStatus: r.booking.status,
        policyCode: r.policyVersion.code,
        policyVersion: r.policyVersion.version,
        adjustments: r.adjustments.map((a) => ({
          id: a.id,
          refundId: a.refundId,
          refundedRentalAmount: a.refundedRentalAmount.toString(),
          adjustmentFeeAmount: a.adjustmentFeeAmount.toString(),
          reason: a.reason,
          createdAt: a.createdAt,
        })),
      })),
    };
  }

  private formatSnapshot(s: {
    id: string;
    bookingId: string;
    providerId: string;
    providerType: string;
    policyVersionId: string;
    grossEligibleRentalAmount: {toString(): string};
    adjustmentAmount: {toString(): string};
    netEligibleRentalAmount: {toString(): string};
    feeRateBps: number;
    feeAmount: {toString(): string};
    currency: string;
    completionEventRef: string;
    recognizedAt: Date;
  }) {
    return {
      id: s.id,
      bookingId: s.bookingId,
      providerId: s.providerId,
      providerType: s.providerType,
      policyVersionId: s.policyVersionId,
      grossEligibleRentalAmount: s.grossEligibleRentalAmount.toString(),
      adjustmentAmount: s.adjustmentAmount.toString(),
      netEligibleRentalAmount: s.netEligibleRentalAmount.toString(),
      feeRateBps: s.feeRateBps,
      feeAmount: s.feeAmount.toString(),
      currency: s.currency,
      completionEventRef: s.completionEventRef,
      recognizedAt: s.recognizedAt,
    };
  }
}
