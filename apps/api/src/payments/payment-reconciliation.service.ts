import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import type {Actor} from '../auth/access.guard';
import {AuditService} from '../audit/audit.module';
import {bookingTime, lockBookingVehicle} from '../bookings/booking-clock';
import {BookingLedger} from '../bookings/booking-ledger';
import {PrismaService} from '../database/prisma.module';
import {RolesService} from '../roles/roles.module';
import type {ExceptionListQueryDto, PaymentListQueryDto, ResolveReconciliationDto} from './payment.dto';
import {areAllAllocationsPaid, canTransitionPayment} from './payment-state';

@Injectable()
export class PaymentReconciliationService {
  constructor(
    private readonly db: PrismaService,
    private readonly roles: RolesService,
    private readonly audit: AuditService,
    private readonly ledger: BookingLedger,
  ) {}

  private async requireReadRole(actor: Actor) {
    const roles = await this.roles.globalRoles(actor.accountId);
    if (!roles.includes('FINANCE') && !roles.includes('ADMIN') && !roles.includes('STAFF')) {
      throw new ForbiddenException();
    }
    return roles;
  }

  private async requireFinanceRole(actor: Actor) {
    if (await this.roles.isInternalControl(actor.accountId)) throw new ForbiddenException();
    const roles = await this.roles.globalRoles(actor.accountId);
    if (!roles.includes('FINANCE') && !roles.includes('ADMIN')) {
      throw new ForbiddenException();
    }
    return roles;
  }

  async listPayments(actor: Actor, query: PaymentListQueryDto) {
    await this.requireReadRole(actor);
    const limit = query.limit ?? 20;
    const where: Prisma.PaymentWhereInput = {
      ...(query.status ? {status: query.status} : {}),
      ...(query.gateway ? {gateway: query.gateway} : {}),
    };
    if (query.before) {
      const exists = await this.db.payment.findFirst({where: {AND: [where, {id: query.before}]}, select: {id: true}});
      if (!exists) throw new NotFoundException();
    }
    const rows = await this.db.payment.findMany({
      where,
      orderBy: [{createdAt: 'desc'}, {id: 'desc'}],
      take: limit + 1,
      ...(query.before ? {cursor: {id: query.before}, skip: 1} : {}),
      include: {
        booking: {select: {id: true, code: true, status: true, paymentExpiresAt: true, customerId: true}},
        allocations: true,
        exceptions: {where: {status: {in: ['OPEN', 'INVESTIGATING', 'REFUND_REQUIRED']}}, select: {id: true, exceptionType: true, status: true}},
      },
    });
    const items = rows.slice(0, limit).map((row) => ({
      id: row.id,
      paymentCode: row.paymentCode,
      bookingId: row.bookingId,
      bookingCode: row.booking.code,
      bookingStatus: row.booking.status,
      gateway: row.gateway,
      status: row.status,
      currency: row.currency,
      totalAmount: row.totalAmount.toString(),
      paidAmount: row.paidAmount.toString(),
      expiresAt: row.expiresAt,
      paidAt: row.paidAt,
      expiredAt: row.expiredAt,
      createdAt: row.createdAt,
      allocations: row.allocations.map((alloc) => ({
        componentType: alloc.componentType,
        expectedAmount: alloc.expectedAmount.toString(),
        paidAmount: alloc.paidAmount.toString(),
        status: alloc.status,
      })),
      openExceptions: row.exceptions,
    }));
    return {items, next: rows.length > limit ? items.at(-1)?.id ?? null : null};
  }

  async paymentDetail(actor: Actor, paymentId: string) {
    await this.requireReadRole(actor);
    const payment = await this.db.payment.findUnique({
      where: {id: paymentId},
      include: {
        booking: {select: {id: true, code: true, status: true, paymentExpiresAt: true, vehicleLabel: true}},
        allocations: true,
        attempts: {orderBy: {attemptNumber: 'desc'}},
        webhookEvents: {orderBy: {receivedAt: 'desc'}, take: 50},
        exceptions: {orderBy: {createdAt: 'desc'}},
        reconciliationLogs: {orderBy: {createdAt: 'desc'}, take: 50},
      },
    });
    if (!payment) throw new NotFoundException();
    return {
      ...payment,
      totalAmount: payment.totalAmount.toString(),
      paidAmount: payment.paidAmount.toString(),
      allocations: payment.allocations.map((a) => ({
        ...a,
        expectedAmount: a.expectedAmount.toString(),
        paidAmount: a.paidAmount.toString(),
      })),
      attempts: payment.attempts.map((a) => ({
        ...a,
        amount: a.amount.toString(),
      })),
      exceptions: payment.exceptions.map((e) => ({
        ...e,
        expectedAmount: e.expectedAmount?.toString() ?? null,
        receivedAmount: e.receivedAmount?.toString() ?? null,
      })),
    };
  }

  async listExceptions(actor: Actor, query: ExceptionListQueryDto) {
    await this.requireReadRole(actor);
    const limit = query.limit ?? 20;
    const rows = await this.db.paymentException.findMany({
      where: query.status ? {status: query.status} : {},
      orderBy: [{createdAt: 'desc'}, {id: 'desc'}],
      take: limit,
      include: {
        payment: {select: {id: true, paymentCode: true, status: true, gateway: true}},
        booking: {select: {id: true, code: true, status: true}},
      },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        paymentId: row.paymentId,
        paymentCode: row.payment?.paymentCode ?? null,
        paymentStatus: row.payment?.status ?? null,
        bookingId: row.bookingId,
        bookingCode: row.booking?.code ?? null,
        bookingStatus: row.booking?.status ?? null,
        exceptionType: row.exceptionType,
        status: row.status,
        expectedAmount: row.expectedAmount?.toString() ?? null,
        receivedAmount: row.receivedAmount?.toString() ?? null,
        gatewayTransactionId: row.gatewayTransactionId,
        summary: row.summary,
        evidenceRef: row.evidenceRef,
        resolutionNote: row.resolutionNote,
        resolvedBy: row.resolvedBy,
        resolvedAt: row.resolvedAt,
        createdAt: row.createdAt,
      })),
    };
  }

  async reconciliationOverview(actor: Actor) {
    await this.requireReadRole(actor);
    const [pendingReview, missingCallback, partial, refundRequired, openExceptions, recentLogs] =
      await Promise.all([
        this.db.payment.count({where: {status: 'REQUIRES_RECONCILIATION'}}),
        this.db.payment.count({
          where: {
            status: {in: ['CREATED', 'PENDING', 'PROCESSING']},
            expiresAt: {lt: new Date()},
          },
        }),
        this.db.payment.count({where: {status: 'PARTIALLY_PAID'}}),
        this.db.payment.count({where: {status: 'REFUND_REQUIRED'}}),
        this.db.paymentException.count({where: {status: {in: ['OPEN', 'INVESTIGATING', 'REFUND_REQUIRED']}}}),
        this.db.paymentReconciliationLog.findMany({
          orderBy: {createdAt: 'desc'},
          take: 25,
          include: {payment: {select: {paymentCode: true}}},
        }),
      ]);
    return {
      summary: {
        requiresReconciliation: pendingReview,
        overdueMissingCallback: missingCallback,
        partiallyPaid: partial,
        refundRequired,
        openExceptions,
      },
      recentLogs: recentLogs.map((log) => ({
        id: log.id,
        paymentId: log.paymentId,
        paymentCode: log.payment.paymentCode,
        exceptionId: log.exceptionId,
        actorId: log.actorId,
        action: log.action,
        previousState: log.previousState,
        nextState: log.nextState,
        reason: log.reason,
        evidenceRef: log.evidenceRef,
        correlationId: log.correlationId,
        createdAt: log.createdAt,
      })),
    };
  }

  async resolve(
    actor: Actor,
    paymentId: string,
    body: ResolveReconciliationDto,
    correlationId: string,
  ) {
    await this.requireFinanceRole(actor);

    const seed = await this.db.payment.findUnique({
      where: {id: paymentId},
      select: {id: true, bookingId: true, booking: {select: {vehicleId: true}}},
    });
    if (!seed) throw new NotFoundException();

    return this.db.$transaction(async (tx) => {
      await lockBookingVehicle(tx, seed.booking.vehicleId);
      await tx.$queryRaw`SELECT id FROM booking WHERE id=${seed.bookingId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM payment WHERE id=${paymentId}::uuid FOR UPDATE`;

      // An exception may have no payment (unknown order), but never one that belongs to another payment.
      if (body.exceptionId && !await tx.paymentException.findFirst({
        where: {id: body.exceptionId, OR: [{paymentId}, {paymentId: null}]}, select: {id: true},
      })) throw new NotFoundException();

      const {now} = await bookingTime(tx);
      const payment = await tx.payment.findUniqueOrThrow({
        where: {id: paymentId},
        include: {allocations: true},
      });
      const booking = await tx.booking.findUniqueOrThrow({
        where: {id: payment.bookingId},
        include: {reservation: true},
      });

      const previousState = {
        paymentStatus: payment.status,
        paidAmount: payment.paidAmount.toString(),
        bookingStatus: booking.status,
      };

      let nextPaymentStatus = payment.status;
      let nextBookingStatus = booking.status;

      if (body.resolution === 'MARK_FAILED') {
        if (!canTransitionPayment(payment.status, 'FAILED')) throw new ConflictException();
        await tx.payment.update({where: {id: payment.id}, data: {status: 'FAILED'}});
        await tx.paymentAllocation.updateMany({
          where: {paymentId: payment.id, status: 'PENDING'},
          data: {status: 'FAILED'},
        });
        nextPaymentStatus = 'FAILED';
      } else if (body.resolution === 'MARK_REFUND_REQUIRED') {
        if (!canTransitionPayment(payment.status, 'REFUND_REQUIRED')) throw new ConflictException();
        await tx.payment.update({where: {id: payment.id}, data: {status: 'REFUND_REQUIRED'}});
        nextPaymentStatus = 'REFUND_REQUIRED';
      } else if (body.resolution === 'KEEP_INVESTIGATING') {
        if (body.exceptionId) {
          await tx.paymentException.update({
            where: {id: body.exceptionId},
            data: {status: 'INVESTIGATING', evidenceRef: body.evidenceRef, resolutionNote: body.reason},
          });
        }
      } else if (body.resolution === 'RESOLVE_EXCEPTION') {
        if (!body.exceptionId) throw new BadRequestException();
        await tx.paymentException.update({
          where: {id: body.exceptionId},
          data: {
            status: 'RESOLVED',
            evidenceRef: body.evidenceRef,
            resolutionNote: body.reason,
            resolvedBy: actor.accountId,
            resolvedAt: now,
          },
        });
      } else if (body.resolution === 'CONFIRM_WITH_VERIFIED_PROOF') {
        // Strictly block confirming an expired booking or released reservation!
        if (
          booking.status !== 'APPROVED_AWAITING_PAYMENT' ||
          !booking.paymentExpiresAt ||
          now.getTime() > booking.paymentExpiresAt.getTime() ||
          !booking.reservation ||
          booking.reservation.releasedAt !== null
        ) {
          throw new ConflictException();
        }
        if (!canTransitionPayment(payment.status, 'SUCCEEDED')) throw new ConflictException();
        if (!body.gatewayTransactionId) throw new BadRequestException();

        for (const alloc of payment.allocations) {
          await tx.paymentAllocation.update({
            where: {id: alloc.id},
            data: {
              status: 'SUCCEEDED',
              paidAmount: alloc.expectedAmount.toString(),
              gatewayTransactionId: body.gatewayTransactionId,
              paidAt: now,
            },
          });
        }
        const checkedAllocs = await tx.paymentAllocation.findMany({where: {paymentId: payment.id}});
        if (!areAllAllocationsPaid(checkedAllocs)) throw new ConflictException();

        await tx.payment.update({
          where: {id: payment.id},
          data: {
            status: 'SUCCEEDED',
            paidAmount: payment.totalAmount.toString(),
            paidAt: now,
          },
        });
        const confirmed = await tx.booking.update({
          where: {id: booking.id},
          data: {status: 'CONFIRMED'},
        });
        await this.ledger.record(tx, confirmed, 'CONFIRMED', correlationId, {
          actorId: actor.accountId,
          fromStatus: booking.status,
          reason: `Reconciled: ${body.evidenceRef}`,
        });
        nextPaymentStatus = 'SUCCEEDED';
        nextBookingStatus = 'CONFIRMED';
      }

      if (body.exceptionId && body.resolution !== 'KEEP_INVESTIGATING' && body.resolution !== 'RESOLVE_EXCEPTION') {
        await tx.paymentException.update({
          where: {id: body.exceptionId},
          data: {
            status: body.resolution === 'MARK_REFUND_REQUIRED' ? 'REFUND_REQUIRED' : 'RESOLVED',
            evidenceRef: body.evidenceRef,
            resolutionNote: body.reason,
            resolvedBy: actor.accountId,
            resolvedAt: now,
          },
        });
      }

      const nextState = {
        paymentStatus: nextPaymentStatus,
        bookingStatus: nextBookingStatus,
      };

      const log = await tx.paymentReconciliationLog.create({
        data: {
          id: randomUUID(),
          paymentId: payment.id,
          exceptionId: body.exceptionId ?? null,
          actorId: actor.accountId,
          action: body.resolution,
          previousState: previousState as Prisma.InputJsonValue,
          nextState: nextState as Prisma.InputJsonValue,
          reason: body.reason,
          evidenceRef: body.evidenceRef,
          correlationId,
        },
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'payment',
        resourceId: payment.id,
        action: 'PAYMENT_RECONCILIATION_' + body.resolution,
        detail: {previousState, nextState, reason: body.reason, evidenceRef: body.evidenceRef},
      });

      return {logId: log.id, ...nextState};
    });
  }
}
