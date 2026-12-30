import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {Prisma} from '@prisma/client';
import {randomBytes, randomUUID} from 'node:crypto';
import type {Actor} from '../auth/access.guard';
import {AuditService} from '../audit/audit.module';
import {bookingTime} from '../bookings/booking-clock';
import {PrismaService} from '../database/prisma.module';
import {FinanceLedgerService} from '../finance/finance-ledger.service';
import {RolesService} from '../roles/roles.module';
import {encryptBankAccountNumber, maskBankAccountNumber} from './bank-crypto';
import {MockPayoutGateway} from './mock-payout.gateway';
import type {
  ExecutePayoutDto,
  PayoutListQueryDto,
  PreparePayoutDto,
  ReconcilePayoutDto,
  UpsertBankAccountDto,
  VerifyBankAccountDto,
} from './payout.dto';
import {
  canRetryPayout,
  canTransitionPayout,
  computeProviderNetAmount,
  evaluatePayoutEligibility,
} from './payout-state';

const hiddenHolder = 'Đã ẩn';
const blockedPayoutStatuses = ['WAITING_FOR_COMPLETION', 'PENDING_RECONCILIATION', 'ON_HOLD'];
/** One settled payout, whether the bank answered at once or Finance confirmed it later. */
const settlementEntries = (net: bigint, transferFee: bigint) => [
  {accountCode: 'PROVIDER_PAYABLE', direction: 'DEBIT' as const, amount: net, memo: 'Settle provider payable'},
  ...(transferFee > 0n
    ? [{accountCode: 'BANK_TRANSFER_FEE_EXPENSE', direction: 'DEBIT' as const, amount: transferFee, memo: 'Transfer fee borne by BonBon (B1.28)'}]
    : []),
  {accountCode: 'PAYOUT_IN_TRANSIT', direction: 'CREDIT' as const, amount: net + transferFee, memo: 'Disbursed payout'},
];
const payoutCode = () => 'PO-' + randomBytes(5).toString('hex').toUpperCase();

@Injectable()
export class ProviderPayoutsService {
  private readonly encryptionSecret: string;

  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
    private readonly roles: RolesService,
    private readonly audit: AuditService,
    private readonly ledger: FinanceLedgerService,
    private readonly gateway: MockPayoutGateway,
  ) {
    this.encryptionSecret =
      this.config.get<string>('BANK_ENCRYPTION_KEY') ||
      this.config.get<string>('JWT_SECRET') ||
      randomBytes(32).toString('hex');
    // docs/security/BANK-KEY-MANAGEMENT.md: a changed JWT_SECRET would make these account numbers unreadable.
    if (!this.config.get<string>('BANK_ENCRYPTION_KEY')) new Logger('BankEncryption').warn('BANK_ENCRYPTION_KEY is not set; bank data depends on JWT_SECRET');
  }

  /**
   * Strict B1.30 RBAC: ONLY FINANCE (NOT Internal Control, NOT ADMIN implicitly!)
   * can independently approve, verify bank accounts, and execute payouts.
   */
  private async requireFinanceOnly(actor: Actor) {
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (isIc) throw new ForbiddenException();
    const roles = await this.roles.globalRoles(actor.accountId);
    if (!roles.includes('FINANCE')) throw new ForbiddenException();
  }

  private async requireInternalRead(actor: Actor) {
    const roles = await this.roles.globalRoles(actor.accountId);
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (!isIc && !roles.includes('FINANCE') && !roles.includes('ADMIN') && !roles.includes('STAFF')) {
      throw new ForbiddenException();
    }
    return {roles, isIc};
  }

  private async assertProviderOwner(actor: Actor, providerId: string) {
    const provider = await this.db.provider.findUnique({
      where: {id: providerId},
      include: {business: {include: {employees: {where: {accountId: actor.accountId, isOwner: true, status: 'ACTIVE', revokedAt: null}}}}},
    });
    if (!provider) throw new NotFoundException();
    const isOwner =
      provider.ownerAccountId === actor.accountId ||
      Boolean(provider.business?.employees.length);
    if (!isOwner) throw new NotFoundException();
    return provider;
  }

  // --- Provider Bank Account Management ---

  async addBankAccount(actor: Actor, body: UpsertBankAccountDto, correlationId: string) {
    await this.assertProviderOwner(actor, body.providerId);
    const last4 = body.accountNumber.slice(-4);
    const encrypted = encryptBankAccountNumber(body.accountNumber, this.encryptionSecret);

    return this.db.$transaction(async (tx) => {
      if (body.isPrimary) {
        await tx.providerBankAccount.updateMany({
          where: {providerId: body.providerId, isPrimary: true},
          data: {isPrimary: false},
        });
      }
      const created = await tx.providerBankAccount.create({
        data: {
          id: randomUUID(),
          providerId: body.providerId,
          bankName: body.bankName,
          bankCode: body.bankCode,
          accountNumberEncrypted: encrypted,
          accountNumberLast4: last4,
          accountHolder: body.accountHolder,
          verificationStatus: 'PENDING',
          isPrimary: Boolean(body.isPrimary),
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'provider_bank_account',
        resourceId: created.id,
        action: 'BANK_ACCOUNT_ADDED',
        detail: {providerId: body.providerId, bankCode: body.bankCode, last4, isPrimary: created.isPrimary},
      });
      return this.formatBankAccount(created);
    });
  }

  async updateBankAccount(
    actor: Actor,
    bankAccountId: string,
    body: UpsertBankAccountDto,
    correlationId: string,
  ) {
    const existing = await this.db.providerBankAccount.findUnique({where: {id: bankAccountId}});
    if (!existing) throw new NotFoundException();
    await this.assertProviderOwner(actor, existing.providerId);

    // Block modifying bank account while an active payout is transferring to it!
    const activePayout = await this.db.providerPayout.findFirst({
      where: {bankAccountId, status: {in: ['PROCESSING', 'UNKNOWN']}},
      select: {id: true},
    });
    if (activePayout) throw new ConflictException();

    const last4 = body.accountNumber.slice(-4);
    const encrypted = encryptBankAccountNumber(body.accountNumber, this.encryptionSecret);

    return this.db.$transaction(async (tx) => {
      if (body.isPrimary) {
        await tx.providerBankAccount.updateMany({
          where: {providerId: existing.providerId, isPrimary: true, id: {not: bankAccountId}},
          data: {isPrimary: false},
        });
      }
      // Updating bank details MUST reset verification to PENDING!
      const updated = await tx.providerBankAccount.update({
        where: {id: bankAccountId},
        data: {
          bankName: body.bankName,
          bankCode: body.bankCode,
          accountNumberEncrypted: encrypted,
          accountNumberLast4: last4,
          accountHolder: body.accountHolder,
          verificationStatus: 'PENDING',
          verifiedAt: null,
          verifiedBy: null,
          isPrimary: body.isPrimary ?? existing.isPrimary,
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'provider_bank_account',
        resourceId: bankAccountId,
        action: 'BANK_ACCOUNT_UPDATED_REVERIFICATION_REQUIRED',
        detail: {bankCode: body.bankCode, last4},
      });
      return this.formatBankAccount(updated);
    });
  }

  async verifyBankAccount(
    actor: Actor,
    bankAccountId: string,
    body: VerifyBankAccountDto,
    correlationId: string,
  ) {
    await this.requireFinanceOnly(actor);
    return this.db.$transaction(async (tx) => {
      const existing = await tx.providerBankAccount.findUnique({where: {id: bankAccountId}});
      if (!existing) throw new NotFoundException();
      const {now} = await bookingTime(tx);
      const nextStatus =
        body.decision === 'VERIFY' ? 'VERIFIED' : body.decision === 'REJECT' ? 'REJECTED' : 'SUSPENDED';

      const updated = await tx.providerBankAccount.update({
        where: {id: bankAccountId},
        data: {
          verificationStatus: nextStatus,
          verifiedAt: nextStatus === 'VERIFIED' ? now : existing.verifiedAt,
          verifiedBy: nextStatus === 'VERIFIED' ? actor.accountId : existing.verifiedBy,
          verificationNote: body.note,
        },
      });
      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'provider_bank_account',
        resourceId: bankAccountId,
        action: 'BANK_ACCOUNT_' + nextStatus,
        detail: {last4: existing.accountNumberLast4, note: body.note},
      });
      return this.formatBankAccount(updated);
    });
  }

  async listProviderBankAccounts(actor: Actor, providerId?: string) {
    const providers = await this.db.provider.findMany({
      where: {
        ...(providerId ? {id: providerId} : {}),
        OR: [
          {ownerAccountId: actor.accountId},
          {business: {employees: {some: {accountId: actor.accountId, isOwner: true, status: 'ACTIVE', revokedAt: null}}}},
        ],
      },
      select: {id: true},
    });
    const ids = providers.map((p) => p.id);
    if (!ids.length) return {items: []};
    const accounts = await this.db.providerBankAccount.findMany({
      where: {providerId: {in: ids}},
      orderBy: [{isPrimary: 'desc'}, {createdAt: 'desc'}],
    });
    return {items: accounts.map((a) => this.formatBankAccount(a))};
  }

  async listAllBankAccountsForFinance(actor: Actor) {
    const {isIc} = await this.requireInternalRead(actor);
    const accounts = await this.db.providerBankAccount.findMany({
      orderBy: [{createdAt: 'desc'}],
      take: 50,
      include: {provider: {select: {id: true, type: true}}},
    });
    return {
      items: accounts.map((a) => ({
        ...this.formatBankAccount(a), ...(isIc ? {accountHolder: hiddenHolder} : {}), providerType: a.provider.type,
      })),
    };
  }

  /** Internal Control sees that an account exists and its status, not whose it is. */
  private hideHolder<T extends {recipientSnapshot: Prisma.JsonValue}>(payout: T): T {
    const snapshot = payout.recipientSnapshot;
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return payout;
    return {...payout, recipientSnapshot: {...snapshot, accountHolder: hiddenHolder}};
  }

  // --- Payout Preparation & Eligibility ---

  async preparePayout(actor: Actor, body: PreparePayoutDto, correlationId: string) {
    await this.requireFinanceOnly(actor);
    const idempotencyKey = (body.idempotencyKey || randomUUID()).toLowerCase();

    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM booking WHERE id=${body.bookingId}::uuid FOR UPDATE`;
      const existingByKey = await tx.providerPayout.findUnique({where: {idempotencyKey}});
      if (existingByKey) {
        if (existingByKey.bookingId !== body.bookingId) throw new ConflictException();
        return this.formatPayout(existingByKey);
      }

      const booking = await tx.booking.findUnique({
        where: {id: body.bookingId},
        include: {
          platformFeeSnapshot: {include: {adjustments: true}},
          payments: {
            where: {status: 'SUCCEEDED'},
            include: {allocations: true, exceptions: {where: {status: {in: ['OPEN', 'INVESTIGATING', 'REFUND_REQUIRED']}}}},
            take: 1,
          },
          disputes: {where: {status: {notIn: ['RESOLVED', 'CLOSED']}}, select: {id: true}},
          payouts: {where: {status: {notIn: ['CANCELLED', 'FAILED']}}},
        },
      });
      if (!booking) throw new NotFoundException();

      const bank = await tx.providerBankAccount.findFirst({
        where: {providerId: booking.providerId, isPrimary: true, verificationStatus: 'VERIFIED'},
      });

      // A payout that was blocked last time is looked at again; a ready, running or paid one is final here.
      const blocked = booking.payouts.find((p) => blockedPayoutStatuses.includes(p.status));
      const payment = booking.payments[0];
      const feeSnap = booking.platformFeeSnapshot;
      const eligibleRental = feeSnap
        ? BigInt(feeSnap.netEligibleRentalAmount.toString())
        : BigInt(payment?.allocations.find((a) => a.componentType === 'RENTAL_FEE')?.paidAmount.toString() ?? '0');
      const platformFee = feeSnap ? BigInt(feeSnap.feeAmount.toString()) : 0n;
      const feeAdj = feeSnap
        ? feeSnap.adjustments.reduce((s, a) => s + BigInt(a.adjustmentFeeAmount.toString()), 0n)
        : 0n;
      // Net payout = Eligible Rental - (Platform Fee - Fee Adjustments)
      const effectiveFee = platformFee > feeAdj ? platformFee - feeAdj : 0n;
      const netAmount = computeProviderNetAmount({
        eligibleRentalRaw: eligibleRental,
        platformFeeRaw: effectiveFee,
      });

      const check = evaluatePayoutEligibility({
        bookingStatus: booking.status,
        hasCompletionEvent: Boolean(feeSnap),
        paymentSucceeded: Boolean(payment),
        hasFeeSnapshot: Boolean(feeSnap),
        hasBlockingDispute: booking.disputes.length > 0,
        hasBlockingExceptionOrRefund: Boolean(payment && payment.exceptions.length > 0),
        hasVerifiedPrimaryBank: Boolean(bank),
        hasExistingActivePayout: booking.payouts.length > 0 && !blocked,
        netAmount,
      });

      if (check.reasons.includes('DUPLICATE_PAYOUT_EXISTS')) throw new ConflictException();

      const recipientSnapshot = bank
        ? {
            bankAccountId: bank.id,
            bankName: bank.bankName,
            bankCode: bank.bankCode,
            accountMasked: maskBankAccountNumber(bank.accountNumberLast4),
            accountHolder: bank.accountHolder,
          }
        : undefined;
      const holdReason = check.reasons.length ? check.reasons.join(', ') : null;
      const event = (payoutId: string, action: string, fromStatus: string | null, toStatus: string, reason: string) =>
        tx.providerPayoutEvent.create({data: {id: randomUUID(), payoutId, actorId: actor.accountId, action, fromStatus, toStatus, reason, correlationId}});

      if (blocked) {
        const sameAmounts = blocked.netAmount.toString() === netAmount.toString()
          && blocked.eligibleRentalAmount.toString() === eligibleRental.toString()
          && blocked.platformFeeAmount.toString() === effectiveFee.toString()
          && blocked.adjustmentAmount.toString() === feeAdj.toString();
        if (sameAmounts) {
          const status = canTransitionPayout(blocked.status, check.suggestedStatus) ? check.suggestedStatus : blocked.status;
          const updated = await tx.providerPayout.update({
            where: {id: blocked.id},
            data: {
              status,
              feeSnapshotId: feeSnap?.id ?? null,
              bankAccountId: bank?.id ?? null,
              recipientSnapshot: recipientSnapshot ?? Prisma.DbNull,
              holdReason,
            },
          });
          if (status !== blocked.status || holdReason !== blocked.holdReason) {
            await event(blocked.id, check.eligible ? 'PAYOUT_READY' : 'PAYOUT_PREVIEW_BLOCKED', blocked.status, status, holdReason ?? 'Eligible for payout');
          }
          return {...this.formatPayout(updated), eligibility: check};
        }
        // Amounts are immutable, so a preview made before the fee was known gives way to a new payout.
        await tx.providerPayout.update({where: {id: blocked.id}, data: {status: 'CANCELLED'}});
        await event(blocked.id, 'PAYOUT_REPLACED', blocked.status, 'CANCELLED', 'Amounts changed after the preview');
      }

      const created = await tx.providerPayout.create({
        data: {
          id: randomUUID(),
          payoutCode: payoutCode(),
          idempotencyKey,
          bookingId: booking.id,
          providerId: booking.providerId,
          feeSnapshotId: feeSnap?.id ?? null,
          bankAccountId: bank?.id ?? null,
          eligibleRentalAmount: eligibleRental.toString(),
          platformFeeAmount: effectiveFee.toString(),
          adjustmentAmount: feeAdj.toString(),
          holdAmount: '0',
          netAmount: netAmount.toString(),
          bankTransferFeeBorneByBonbon: '0',
          currency: 'VND',
          status: check.suggestedStatus,
          recipientSnapshot,
          holdReason,
        },
      });
      await event(created.id, check.eligible ? 'PAYOUT_READY' : 'PAYOUT_PREVIEW_BLOCKED', null, created.status, holdReason ?? 'Eligible for payout');
      return {...this.formatPayout(created), eligibility: check};
    });
  }

  // --- Finance Independent Execution (B1.30: NO Admin co-approval required!) ---

  async executePayout(
    actor: Actor,
    payoutId: string,
    body: ExecutePayoutDto,
    correlationId: string,
    isRetry = false,
  ) {
    await this.requireFinanceOnly(actor);
    const seed = await this.db.providerPayout.findUnique({where: {id: payoutId}, select: {bookingId: true}});
    if (!seed) throw new NotFoundException();
    const result = await this.db.$transaction(async (tx) => {
      // Same order as preparePayout: booking, then payout.
      await tx.$queryRaw`SELECT id FROM booking WHERE id=${seed.bookingId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM provider_payout WHERE id=${payoutId}::uuid FOR UPDATE`;
      const payout = await tx.providerPayout.findUniqueOrThrow({
        where: {id: payoutId},
        include: {bankAccount: true, attempts: {orderBy: {attemptNumber: 'desc'}, take: 1}},
      });

      if (isRetry) {
        if (!canRetryPayout(payout.status)) throw new ConflictException();
      } else if (!['READY', 'MANUAL_REVIEW_REQUIRED'].includes(payout.status)) {
        throw new ConflictException();
      }
      // B1.29: the last transfer may have reached the bank. Finance must first state that it failed.
      if (!isRetry && payout.attempts[0]?.status === 'UNKNOWN') throw new ConflictException();
      if (await tx.providerPayout.findFirst({
        where: {bookingId: payout.bookingId, id: {not: payoutId}, status: {notIn: ['CANCELLED', 'FAILED']}}, select: {id: true},
      })) throw new ConflictException();

      // Things that blocked preparation may have happened since the payout became ready.
      const [dispute, exception] = await Promise.all([
        tx.customerDispute.findFirst({where: {bookingId: payout.bookingId, status: {notIn: ['RESOLVED', 'CLOSED']}}, select: {id: true}}),
        tx.paymentException.findFirst({
          where: {payment: {bookingId: payout.bookingId, status: 'SUCCEEDED'}, status: {in: ['OPEN', 'INVESTIGATING', 'REFUND_REQUIRED']}}, select: {id: true},
        }),
      ]);
      if (dispute || exception) {
        if (payout.status === 'READY') {
          const holdReason = dispute ? 'BLOCKED_BY_OPEN_DISPUTE' : 'BLOCKED_BY_UNRESOLVED_EXCEPTION';
          await tx.providerPayout.update({where: {id: payoutId}, data: {status: 'ON_HOLD', holdReason}});
          await tx.providerPayoutEvent.create({data: {id: randomUUID(), payoutId, actorId: actor.accountId, action: 'PAYOUT_HELD',
            fromStatus: payout.status, toStatus: 'ON_HOLD', reason: holdReason, correlationId}});
        }
        return null; // commit the hold, then answer 409
      }
      if (!payout.bankAccount || payout.bankAccount.verificationStatus !== 'VERIFIED') {
        throw new ConflictException();
      }
      if (!this.gateway.isEnabled()) throw new ForbiddenException();
      if (!canTransitionPayout(payout.status, 'PROCESSING')) throw new ConflictException();

      const {now} = await bookingTime(tx);
      const attemptNumber = (payout.attempts[0]?.attemptNumber ?? 0) + 1;
      const internalRef = `${payout.payoutCode.replace(/-/g, '')}A${attemptNumber}`;
      const transferFee = BigInt(body.bankTransferFeeVnd ?? '0');

      await tx.providerPayout.update({
        where: {id: payoutId},
        data: {
          status: 'PROCESSING',
          approvedBy: actor.accountId,
          approvedAt: now,
          isManual: Boolean(body.manualReason) || payout.isManual,
          manualReason: body.manualReason ?? payout.manualReason,
          manualEvidenceRef: body.evidenceRef ?? payout.manualEvidenceRef,
          bankTransferFeeBorneByBonbon: transferFee.toString(),
        },
      });

      const gwRes = await this.gateway.transfer({
        internalReference: internalRef,
        amountVnd: BigInt(payout.netAmount.toString()),
        bankCode: payout.bankAccount.bankCode,
        accountLast4: payout.bankAccount.accountNumberLast4,
        scenario: body.scenario,
      });

      await tx.providerPayoutAttempt.create({
        data: {
          id: randomUUID(),
          payoutId,
          attemptNumber,
          gateway: 'MOCK',
          internalReference: internalRef,
          externalReference: gwRes.externalReference ?? null,
          amount: payout.netAmount.toString(),
          currency: 'VND',
          status: gwRes.status,
          responseCode: gwRes.responseCode,
          requestPayload: gwRes.sanitizedRequestPayload as Prisma.InputJsonValue,
          responsePayload: gwRes.sanitizedResponsePayload as Prisma.InputJsonValue,
          completedAt: gwRes.status === 'UNKNOWN' ? null : now,
        },
      });

      const finalStatus = gwRes.status;
      const updated = await tx.providerPayout.update({
        where: {id: payoutId},
        data: {
          status: finalStatus,
          externalReference: gwRes.externalReference ?? payout.externalReference,
          completedAt: finalStatus === 'SUCCEEDED' ? now : null,
        },
      });

      await tx.providerPayoutEvent.create({
        data: {
          id: randomUUID(),
          payoutId,
          actorId: actor.accountId,
          action: (isRetry ? 'RETRY_' : 'EXECUTE_') + finalStatus,
          fromStatus: payout.status,
          toStatus: finalStatus,
          reason: body.manualReason ?? `Gateway response ${gwRes.responseCode}`,
          evidenceRef: body.evidenceRef ?? null,
          correlationId,
        },
      });

      if (finalStatus === 'SUCCEEDED') {
        await this.ledger.postTransaction(tx, {
          idempotencyKey: `payout-succeeded:${payoutId}`,
          sourceType: 'PROVIDER_PAYOUT',
          sourceId: payoutId,
          bookingId: payout.bookingId,
          description: `Giải ngân nhà cung cấp ${payout.payoutCode}`,
          actorId: actor.accountId,
          correlationId,
          entries: settlementEntries(BigInt(payout.netAmount.toString()), transferFee),
        });
      }

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'provider_payout',
        resourceId: payoutId,
        action: 'PAYOUT_' + finalStatus,
        detail: {
          netAmount: payout.netAmount.toString(),
          bankTransferFeeBorneByBonbon: transferFee.toString(),
          externalReference: gwRes.externalReference ?? null,
          isRetry,
        },
      });
      return this.formatPayout(updated);
    });
    if (!result) throw new ConflictException();
    return result;
  }

  async reconcilePayout(
    actor: Actor,
    payoutId: string,
    body: ReconcilePayoutDto,
    correlationId: string,
  ) {
    await this.requireFinanceOnly(actor);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM provider_payout WHERE id=${payoutId}::uuid FOR UPDATE`;
      const payout = await tx.providerPayout.findUnique({where: {id: payoutId}});
      if (!payout) throw new NotFoundException();
      if (!['UNKNOWN', 'FAILED', 'MANUAL_REVIEW_REQUIRED'].includes(payout.status)) {
        throw new ConflictException();
      }
      const {now} = await bookingTime(tx);
      const target =
        body.resolution === 'MARK_SUCCEEDED'
          ? 'SUCCEEDED'
          : body.resolution === 'MARK_FAILED'
            ? 'FAILED'
            : 'MANUAL_REVIEW_REQUIRED';

      if (target === 'SUCCEEDED' && !body.externalReference) throw new ConflictException();
      if (!canTransitionPayout(payout.status, target)) throw new ConflictException();

      const updated = await tx.providerPayout.update({
        where: {id: payoutId},
        data: {
          status: target,
          externalReference: body.externalReference ?? payout.externalReference,
          completedAt: target === 'SUCCEEDED' ? now : payout.completedAt,
          manualReason: body.reason,
          manualEvidenceRef: body.evidenceRef,
        },
      });
      await tx.providerPayoutEvent.create({
        data: {
          id: randomUUID(),
          payoutId,
          actorId: actor.accountId,
          action: 'RECONCILE_' + target,
          fromStatus: payout.status,
          toStatus: target,
          reason: body.reason,
          evidenceRef: body.evidenceRef,
          correlationId,
        },
      });
      if (target === 'SUCCEEDED') {
        await this.ledger.postTransaction(tx, {
          idempotencyKey: `payout-succeeded:${payoutId}`,
          sourceType: 'PROVIDER_PAYOUT',
          sourceId: payoutId,
          bookingId: payout.bookingId,
          description: `Đối soát giải ngân thành công ${payout.payoutCode}`,
          actorId: actor.accountId,
          correlationId,
          entries: settlementEntries(BigInt(payout.netAmount.toString()), BigInt(payout.bankTransferFeeBorneByBonbon.toString())),
        });
      }
      return this.formatPayout(updated);
    });
  }

  // --- Read Queries ---

  async listFinancePayouts(actor: Actor, query: PayoutListQueryDto) {
    const {isIc} = await this.requireInternalRead(actor);
    const rows = await this.db.providerPayout.findMany({
      where: query.status ? {status: query.status} : {},
      orderBy: [{createdAt: 'desc'}],
      take: 50,
      include: {booking: {select: {code: true, status: true}}},
    });
    return {
      items: rows.map((r) => ({
        ...(isIc ? this.hideHolder(this.formatPayout(r)) : this.formatPayout(r)),
        bookingCode: r.booking.code,
        bookingStatus: r.booking.status,
      })),
    };
  }

  async getPayoutDetail(actor: Actor, payoutId: string) {
    const {isIc} = await this.requireInternalRead(actor);
    const row = await this.db.providerPayout.findUnique({
      where: {id: payoutId},
      include: {
        booking: {select: {code: true, status: true, vehicleLabel: true}},
        attempts: {orderBy: {attemptNumber: 'desc'}},
        events: {orderBy: {createdAt: 'desc'}},
      },
    });
    if (!row) throw new NotFoundException();
    return {
      ...(isIc ? this.hideHolder(this.formatPayout(row)) : this.formatPayout(row)),
      bookingCode: row.booking.code,
      bookingStatus: row.booking.status,
      vehicleLabel: row.booking.vehicleLabel,
      attempts: row.attempts.map((a) => ({...a, amount: a.amount.toString()})),
      events: row.events,
    };
  }

  async providerFinanceSummary(actor: Actor) {
    const providers = await this.db.provider.findMany({
      where: {
        OR: [
          {ownerAccountId: actor.accountId},
          {business: {employees: {some: {accountId: actor.accountId, isOwner: true, status: 'ACTIVE', revokedAt: null}}}},
        ],
      },
      select: {id: true, type: true},
    });
    const ids = providers.map((p) => p.id);
    if (!ids.length) {
      return {
        providerIds: [],
        totalPaidOut: '0',
        pendingExpected: '0',
        totalPlatformFees: '0',
        payouts: [],
        fees: [],
      };
    }
    const [payouts, fees] = await Promise.all([
      this.db.providerPayout.findMany({
        where: {providerId: {in: ids}},
        orderBy: {createdAt: 'desc'},
        include: {booking: {select: {code: true, status: true}}},
      }),
      this.db.platformFeeSnapshot.findMany({
        where: {providerId: {in: ids}},
        orderBy: {recognizedAt: 'desc'},
        include: {booking: {select: {code: true}}},
      }),
    ]);
    const totalPaidOut = payouts
      .filter((p) => p.status === 'SUCCEEDED')
      .reduce((s, p) => s + BigInt(p.netAmount.toString()), 0n);
    const pendingExpected = payouts
      .filter((p) => !['SUCCEEDED', 'CANCELLED', 'FAILED'].includes(p.status))
      .reduce((s, p) => s + BigInt(p.netAmount.toString()), 0n);
    const totalPlatformFees = fees.reduce((s, f) => s + BigInt(f.feeAmount.toString()), 0n);
    return {
      providerIds: ids,
      totalPaidOut: totalPaidOut.toString(),
      pendingExpected: pendingExpected.toString(),
      totalPlatformFees: totalPlatformFees.toString(),
      payouts: payouts.map((p) => ({
        ...this.formatPayout(p),
        bookingCode: p.booking.code,
        bookingStatus: p.booking.status,
      })),
      fees: fees.map((f) => ({
        id: f.id,
        bookingCode: f.booking.code,
        grossEligibleRentalAmount: f.grossEligibleRentalAmount.toString(),
        feeRateBps: f.feeRateBps,
        feeAmount: f.feeAmount.toString(),
        recognizedAt: f.recognizedAt,
      })),
    };
  }

  async financialOverview(actor: Actor) {
    await this.requireInternalRead(actor);
    const [balances, payoutCounts, feeSum, paymentSum, depositSum] = await Promise.all([
      this.ledger.accountBalances(),
      this.db.providerPayout.groupBy({by: ['status'], _count: true}),
      this.db.platformFeeSnapshot.aggregate({_sum: {feeAmount: true}}),
      this.db.payment.aggregate({where: {status: 'SUCCEEDED'}, _sum: {paidAmount: true}}),
      this.db.paymentAllocation.aggregate({
        where: {componentType: 'DEPOSIT', status: 'SUCCEEDED'},
        _sum: {paidAmount: true},
      }),
    ]);
    return {
      collectedPayments: paymentSum._sum.paidAmount?.toString() ?? '0',
      depositsHeldNotRevenue: depositSum._sum.paidAmount?.toString() ?? '0',
      recognizedPlatformFees: feeSum._sum.feeAmount?.toString() ?? '0',
      payoutCounts,
      ledgerAccounts: balances,
    };
  }

  private formatBankAccount(a: {
    id: string;
    providerId: string;
    bankName: string;
    bankCode: string;
    accountNumberLast4: string;
    accountHolder: string;
    verificationStatus: string;
    isPrimary: boolean;
    verifiedAt: Date | null;
    verificationNote: string | null;
    createdAt: Date;
  }) {
    return {
      id: a.id,
      providerId: a.providerId,
      bankName: a.bankName,
      bankCode: a.bankCode,
      accountNumberMasked: maskBankAccountNumber(a.accountNumberLast4),
      accountHolder: a.accountHolder,
      verificationStatus: a.verificationStatus,
      isPrimary: a.isPrimary,
      verifiedAt: a.verifiedAt,
      verificationNote: a.verificationNote,
      createdAt: a.createdAt,
    };
  }

  private formatPayout(p: {
    id: string;
    payoutCode: string;
    bookingId: string;
    providerId: string;
    feeSnapshotId: string | null;
    bankAccountId: string | null;
    eligibleRentalAmount: Prisma.Decimal;
    platformFeeAmount: Prisma.Decimal;
    adjustmentAmount: Prisma.Decimal;
    holdAmount: Prisma.Decimal;
    netAmount: Prisma.Decimal;
    bankTransferFeeBorneByBonbon: Prisma.Decimal;
    currency: string;
    status: string;
    isManual: boolean;
    gateway: string;
    externalReference: string | null;
    recipientSnapshot: Prisma.JsonValue;
    holdReason: string | null;
    manualReason: string | null;
    manualEvidenceRef: string | null;
    completedAt: Date | null;
    createdAt: Date;
  }) {
    return {
      id: p.id,
      payoutCode: p.payoutCode,
      bookingId: p.bookingId,
      providerId: p.providerId,
      feeSnapshotId: p.feeSnapshotId,
      bankAccountId: p.bankAccountId,
      eligibleRentalAmount: p.eligibleRentalAmount.toString(),
      platformFeeAmount: p.platformFeeAmount.toString(),
      adjustmentAmount: p.adjustmentAmount.toString(),
      holdAmount: p.holdAmount.toString(),
      netAmount: p.netAmount.toString(),
      bankTransferFeeBorneByBonbon: p.bankTransferFeeBorneByBonbon.toString(),
      currency: p.currency,
      status: p.status,
      isManual: p.isManual,
      gateway: p.gateway,
      externalReference: p.externalReference,
      recipientSnapshot: p.recipientSnapshot,
      holdReason: p.holdReason,
      manualReason: p.manualReason,
      manualEvidenceRef: p.manualEvidenceRef,
      completedAt: p.completedAt,
      createdAt: p.createdAt,
    };
  }
}
