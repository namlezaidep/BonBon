import {ForbiddenException, Injectable, NotFoundException} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import type {Actor} from '../auth/access.guard';
import {BookingClock, bookingTime} from '../bookings/booking-clock';
import {PrismaService} from '../database/prisma.module';
import {MockGatewayAdapter} from './gateways/mock/mock-gateway.adapter';
import {VnpayAdapter} from './gateways/vnpay/vnpay.adapter';
import type {SimulateMockPaymentDto} from './payment.dto';
import {computeCheckoutTotals} from './payment-state';
import {PaymentWebhookService} from './payment-webhook.service';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: PrismaService,
    private readonly clock: BookingClock,
    private readonly vnpay: VnpayAdapter,
    private readonly mock: MockGatewayAdapter,
    private readonly webhooks: PaymentWebhookService,
  ) {}

  async listByBooking(actor: Actor, bookingId: string, correlationId: string) {
    const booking = await this.db.booking.findUnique({
      where: {id: bookingId},
      include: {price: true, reservation: true},
    });
    if (!booking || booking.customerId !== actor.accountId) throw new NotFoundException();

    if (
      booking.status === 'APPROVED_AWAITING_PAYMENT' &&
      booking.paymentExpiresAt &&
      booking.paymentExpiresAt <= (await bookingTime(this.db)).now
    ) {
      await this.clock.reconcile(booking.vehicleId, correlationId).catch(() => undefined);
    }

    const fresh = await this.db.booking.findUniqueOrThrow({
      where: {id: bookingId},
      include: {
        price: true,
        reservation: true,
        payments: {
          orderBy: [{createdAt: 'desc'}, {id: 'desc'}],
          include: {
            allocations: {orderBy: {componentType: 'asc'}},
            attempts: {orderBy: {attemptNumber: 'desc'}, take: 5},
          },
        },
      },
    });

    const {now} = await bookingTime(this.db);
    let depositStatus: 'APPROVED' | 'OWNER_APPROVAL_REQUIRED' = 'OWNER_APPROVAL_REQUIRED';
    let checkoutAllowed = false;
    let blockReason: string | null = null;
    let rentAmount = fresh.price?.rentAmount.toString() ?? '0';
    let depositAmount: string | null = null;
    let totalAmount: string | null = null;

    if (!fresh.price) {
      blockReason = 'PRICE_SNAPSHOT_MISSING';
    } else if (fresh.price.depositAmount === null || !fresh.price.depositPolicyVersionId) {
      depositStatus = 'OWNER_APPROVAL_REQUIRED';
      blockReason = 'OWNER_APPROVAL_REQUIRED';
    } else {
      depositStatus = 'APPROVED';
      const totals = computeCheckoutTotals(
        fresh.price.rentAmount.toString(),
        fresh.price.depositAmount.toString(),
        fresh.price.currency,
      );
      rentAmount = totals.rentAmount.toString();
      depositAmount = totals.depositAmount.toString();
      totalAmount = totals.totalAmount.toString();

      if (fresh.status !== 'APPROVED_AWAITING_PAYMENT') {
        blockReason = 'BOOKING_NOT_AWAITING_PAYMENT';
      } else if (fresh.clockStatus !== 'READY' || !fresh.paymentExpiresAt) {
        blockReason = 'DEADLINE_NOT_READY';
      } else if (now.getTime() > fresh.paymentExpiresAt.getTime()) {
        blockReason = 'PAYMENT_DEADLINE_EXPIRED';
      } else if (!fresh.reservation || fresh.reservation.releasedAt !== null) {
        blockReason = 'RESERVATION_NOT_ACTIVE';
      } else if (
        fresh.payments.some((p) =>
          ['SUCCEEDED', 'PARTIALLY_PAID', 'REQUIRES_RECONCILIATION', 'REFUND_REQUIRED'].includes(p.status),
        )
      ) {
        blockReason = 'PAYMENT_ALREADY_RECORDED';
      } else {
        checkoutAllowed = true;
      }
    }

    return {
      bookingId: fresh.id,
      bookingCode: fresh.code,
      bookingStatus: fresh.status,
      vehicleLabel: fresh.vehicleLabel,
      paymentExpiresAt: fresh.paymentExpiresAt,
      serverNow: now,
      currency: fresh.price?.currency ?? 'VND',
      rentAmount,
      depositAmount,
      totalAmount,
      depositStatus,
      checkoutAllowed,
      blockReason,
      availableGateways: {
        mockEnabled: this.mock.isConfigured(),
        vnpayConfigured: this.vnpay.isConfigured(),
        vnpayStatus: this.vnpay.getEnvironmentStatus(),
      },
      payments: fresh.payments.map((p) => ({
        id: p.id,
        paymentCode: p.paymentCode,
        gateway: p.gateway,
        status: p.status,
        currency: p.currency,
        totalAmount: p.totalAmount.toString(),
        paidAmount: p.paidAmount.toString(),
        expiresAt: p.expiresAt,
        paidAt: p.paidAt,
        expiredAt: p.expiredAt,
        createdAt: p.createdAt,
        allocations: p.allocations.map((a) => ({
          componentType: a.componentType,
          expectedAmount: a.expectedAmount.toString(),
          paidAmount: a.paidAmount.toString(),
          status: a.status,
          paidAt: a.paidAt,
        })),
        attempts: p.attempts.map((a) => ({
          id: a.id,
          attemptNumber: a.attemptNumber,
          gatewayOrderId: a.gatewayOrderId,
          status: a.status,
          responseCode: a.responseCode,
          createdAt: a.createdAt,
          completedAt: a.completedAt,
        })),
      })),
    };
  }

  async getPayment(actor: Actor, paymentId: string) {
    const payment = await this.db.payment.findUnique({
      where: {id: paymentId},
      include: {
        booking: {
          select: {
            id: true,
            code: true,
            customerId: true,
            status: true,
            vehicleLabel: true,
            paymentExpiresAt: true,
          },
        },
        allocations: {orderBy: {componentType: 'asc'}},
        attempts: {orderBy: {attemptNumber: 'desc'}, take: 5},
      },
    });
    if (!payment || payment.booking.customerId !== actor.accountId) throw new NotFoundException();
    const {now} = await bookingTime(this.db);
    return {
      id: payment.id,
      paymentCode: payment.paymentCode,
      bookingId: payment.bookingId,
      bookingCode: payment.booking.code,
      bookingStatus: payment.booking.status,
      vehicleLabel: payment.booking.vehicleLabel,
      gateway: payment.gateway,
      status: payment.status,
      currency: payment.currency,
      totalAmount: payment.totalAmount.toString(),
      paidAmount: payment.paidAmount.toString(),
      expiresAt: payment.expiresAt,
      paidAt: payment.paidAt,
      expiredAt: payment.expiredAt,
      serverNow: now,
      allocations: payment.allocations.map((a) => ({
        componentType: a.componentType,
        expectedAmount: a.expectedAmount.toString(),
        paidAmount: a.paidAmount.toString(),
        status: a.status,
        paidAt: a.paidAt,
      })),
      attempts: payment.attempts.map((a) => ({
        id: a.id,
        attemptNumber: a.attemptNumber,
        gatewayOrderId: a.gatewayOrderId,
        status: a.status,
        responseCode: a.responseCode,
        createdAt: a.createdAt,
        completedAt: a.completedAt,
      })),
    };
  }

  async getStatus(actor: Actor, paymentId: string) {
    const detail = await this.getPayment(actor, paymentId);
    return {
      paymentId: detail.id,
      paymentCode: detail.paymentCode,
      bookingId: detail.bookingId,
      bookingStatus: detail.bookingStatus,
      status: detail.status,
      totalAmount: detail.totalAmount,
      paidAmount: detail.paidAmount,
      currency: detail.currency,
      paidAt: detail.paidAt,
      expiresAt: detail.expiresAt,
      serverNow: detail.serverNow,
    };
  }

  async getMockAttemptForCustomer(actor: Actor, attemptId: string) {
    if (!this.mock.isConfigured()) throw new ForbiddenException();
    const attempt = await this.db.paymentAttempt.findUnique({
      where: {id: attemptId},
      include: {
        payment: {
          include: {
            booking: {
              select: {id: true, code: true, customerId: true, vehicleLabel: true, status: true},
            },
            allocations: {orderBy: {componentType: 'asc'}},
          },
        },
      },
    });
    if (!attempt || attempt.gateway !== 'MOCK' || attempt.payment.booking.customerId !== actor.accountId) {
      throw new NotFoundException();
    }
    return {
      attemptId: attempt.id,
      paymentId: attempt.paymentId,
      bookingId: attempt.payment.bookingId,
      bookingCode: attempt.payment.booking.code,
      bookingStatus: attempt.payment.booking.status,
      vehicleLabel: attempt.payment.booking.vehicleLabel,
      gatewayOrderId: attempt.gatewayOrderId,
      amount: attempt.amount.toString(),
      currency: attempt.currency,
      status: attempt.status,
      paymentStatus: attempt.payment.status,
      expiresAt: attempt.payment.expiresAt,
      allocations: attempt.payment.allocations.map((a) => ({
        componentType: a.componentType,
        expectedAmount: a.expectedAmount.toString(),
        status: a.status,
      })),
    };
  }

  /**
   * Local dev/test Mock Gateway action: signs a mock IPN payload and submits it through
   * the exact same server-side IPN verification pipeline as an external gateway!
   */
  async simulateMockPayment(
    actor: Actor,
    attemptId: string,
    body: SimulateMockPaymentDto,
    correlationId: string,
  ) {
    if (!this.mock.isConfigured()) throw new ForbiddenException();
    const attempt = await this.db.paymentAttempt.findUnique({
      where: {id: attemptId},
      include: {
        payment: {
          include: {
            booking: {select: {customerId: true}},
            allocations: true,
          },
        },
      },
    });
    if (!attempt || attempt.gateway !== 'MOCK' || attempt.payment.booking.customerId !== actor.accountId) {
      throw new NotFoundException();
    }

    const rentAlloc = attempt.payment.allocations.find((a) => a.componentType === 'RENTAL_FEE');
    const depAlloc = attempt.payment.allocations.find((a) => a.componentType === 'DEPOSIT');
    const txnId = 'MOCKTXN-' + randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
    const nowIso = new Date().toISOString();

    const payload: Record<string, unknown> = {
      eventId: 'mockevt-' + randomUUID(),
      gatewayOrderId: attempt.gatewayOrderId,
      gatewayTransactionId: txnId,
      merchantCode: 'BONBON_MOCK',
      currency: 'VND',
      amountVnd: attempt.amount.toString(),
      paidAt: nowIso,
    };

    if (body.scenario === 'SUCCEED') {
      payload.outcome = 'SUCCEEDED';
      payload.responseCode = '00';
    } else if (body.scenario === 'FAIL') {
      payload.outcome = 'FAILED';
      payload.responseCode = '24';
    } else if (body.scenario === 'TIMEOUT') {
      payload.outcome = 'UNKNOWN';
      payload.responseCode = '91';
    } else if (body.scenario === 'PARTIAL_RENT_ONLY') {
      payload.outcome = 'PARTIAL';
      payload.responseCode = 'PARTIAL';
      payload.componentOutcomes = [
        {
          componentType: 'RENTAL_FEE',
          status: 'SUCCEEDED',
          paidAmountVnd: rentAlloc?.expectedAmount.toString() ?? '0',
          gatewayTransactionId: txnId + '-R',
        },
        {
          componentType: 'DEPOSIT',
          status: 'FAILED',
          paidAmountVnd: '0',
        },
      ];
    } else if (body.scenario === 'PARTIAL_DEPOSIT_ONLY') {
      payload.outcome = 'PARTIAL';
      payload.responseCode = 'PARTIAL';
      payload.componentOutcomes = [
        {
          componentType: 'RENTAL_FEE',
          status: 'FAILED',
          paidAmountVnd: '0',
        },
        {
          componentType: 'DEPOSIT',
          status: 'SUCCEEDED',
          paidAmountVnd: depAlloc?.expectedAmount.toString() ?? '0',
          gatewayTransactionId: txnId + '-D',
        },
      ];
    }

    const signature = this.mock.signPayload(payload);
    const outcome = await this.webhooks.handleMockIpn(
      payload,
      {'x-bonbon-mock-signature': signature},
      correlationId,
    );
    return {
      paymentId: attempt.paymentId,
      bookingId: attempt.payment.bookingId,
      scenario: body.scenario,
      ...outcome,
    };
  }
}
