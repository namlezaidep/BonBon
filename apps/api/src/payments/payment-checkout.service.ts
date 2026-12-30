import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {Prisma} from '@prisma/client';
import {randomBytes, randomUUID} from 'node:crypto';
import type {Actor} from '../auth/access.guard';
import {AuditService} from '../audit/audit.module';
import {BookingClock, bookingTime, lockBookingVehicle} from '../bookings/booking-clock';
import {assertVehicleSafe} from '../vehicles/vehicle-safety';
import {PrismaService} from '../database/prisma.module';
import {MockGatewayAdapter} from './gateways/mock/mock-gateway.adapter';
import {VnpayAdapter} from './gateways/vnpay/vnpay.adapter';
import type {CheckoutBookingDto} from './payment.dto';
import type {PaymentGatewayAdapter} from './payment.gateway.interface';
import {
  buildAllocations,
  computeCheckoutTotals,
  openOrSettledPaymentStatuses,
  type PaymentGateway,
} from './payment-state';

function generatePaymentCode(): string {
  return 'PAY-' + randomBytes(6).toString('hex').toUpperCase();
}

function generateGatewayOrderId(paymentCode: string, attemptNumber: number): string {
  return `${paymentCode.replace(/-/g, '')}A${attemptNumber}`;
}

@Injectable()
export class PaymentCheckoutService {
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
    private readonly clock: BookingClock,
    private readonly audit: AuditService,
    private readonly vnpay: VnpayAdapter,
    private readonly mock: MockGatewayAdapter,
  ) {}

  private pickAdapter(requested?: PaymentGateway): PaymentGatewayAdapter {
    const preferred =
      requested ||
      (this.config.get<string>('PAYMENT_GATEWAY_DEFAULT')?.toUpperCase() as PaymentGateway | undefined) ||
      (this.vnpay.isConfigured() ? 'VNPAY' : 'MOCK');

    if (preferred === 'VNPAY') {
      if (!this.vnpay.isConfigured()) throw new ServiceUnavailableException();
      return this.vnpay;
    }
    if (preferred === 'MOCK') {
      if (!this.mock.isConfigured()) throw new ForbiddenException();
      return this.mock;
    }
    throw new BadRequestException();
  }

  async checkout(
    actor: Actor,
    bookingId: string,
    body: CheckoutBookingDto,
    correlationId: string,
    ipAddr: string,
    headerIdempotencyKey?: string,
  ) {
    const idempotencyKey = (headerIdempotencyKey?.trim() || body.idempotencyKey || randomUUID()).toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      throw new BadRequestException();
    }

    const seed = await this.db.booking.findUnique({
      where: {id: bookingId},
      select: {id: true, customerId: true, vehicleId: true},
    });
    if (!seed || seed.customerId !== actor.accountId) throw new NotFoundException();

    const adapter = this.pickAdapter(body.gateway);

    return this.db.$transaction(async (tx) => {
      // Lock order: vehicle -> booking -> payment
      await lockBookingVehicle(tx, seed.vehicleId);
      await tx.$queryRaw`SELECT id FROM booking WHERE id=${bookingId}::uuid FOR UPDATE`;

      const booking = await tx.booking.findUniqueOrThrow({
        where: {id: bookingId},
        include: {price: true, policies: true, reservation: true},
      });
      if (booking.customerId !== actor.accountId) throw new NotFoundException();

      // Reconcile overdue holds first under the exact same vehicle lock
      await this.clock.reconcileLocked(tx, booking.vehicleId, correlationId, {
        start: booking.startAt,
        end: booking.endAt,
      });

      const fresh = await tx.booking.findUniqueOrThrow({
        where: {id: bookingId},
        include: {price: true, reservation: true},
      });

      if (fresh.status !== 'APPROVED_AWAITING_PAYMENT') throw new ConflictException();
      await assertVehicleSafe(tx, fresh.vehicleId);
      if (fresh.clockStatus !== 'READY' || !fresh.paymentExpiresAt) throw new ConflictException();
      const {now} = await bookingTime(tx);
      if (now.getTime() > fresh.paymentExpiresAt.getTime()) throw new ConflictException();
      if (!fresh.reservation || fresh.reservation.releasedAt !== null) throw new ConflictException();
      if (!fresh.price) throw new ConflictException();

      // Enforce approved deposit snapshot — never invent or fetch live Vehicle/Policy pricing!
      let totals;
      try {
        totals = computeCheckoutTotals(
          fresh.price.rentAmount.toString(),
          fresh.price.depositAmount?.toString() ?? null,
          fresh.price.currency,
        );
      } catch (err) {
        if (err instanceof Error && err.message === 'OWNER_APPROVAL_REQUIRED') {
          throw new ConflictException();
        }
        throw new BadRequestException();
      }
      if (!fresh.price.depositPolicyVersionId) {
        throw new ConflictException();
      }

      // Check idempotency key first
      const byKey = await tx.payment.findUnique({
        where: {bookingId_idempotencyKey: {bookingId, idempotencyKey}},
        include: {allocations: true, attempts: {orderBy: {attemptNumber: 'desc'}, take: 1}},
      });
      if (byKey) {
        if (body.gateway && byKey.gateway !== body.gateway) throw new ConflictException();
        const latestAttempt = byKey.attempts[0];
        if (!latestAttempt) throw new ConflictException();
        const recreated =
          byKey.status === 'PENDING' || byKey.status === 'CREATED'
            ? await adapter.createPaymentUrl({
                gatewayOrderId: latestAttempt.gatewayOrderId,
                attemptId: latestAttempt.id,
                paymentId: byKey.id,
                bookingCode: fresh.code,
                amountVnd: totals.totalAmount,
                currency: 'VND',
                orderInfo: `Thanh toan don thue xe BonBon ${fresh.code}`,
                ipAddr,
                createdAt: latestAttempt.createdAt,
                expiresAt: byKey.expiresAt,
                returnUrl: this.config.get<string>('VNPAY_RETURN_URL') || '',
                locale: body.locale,
              })
            : null;
        return this.formatCheckoutResponse(byKey, latestAttempt, totals, recreated?.paymentUrl ?? null, true);
      }

      // Guard against creating a second open/settled/unresolved payment for the same booking
      const activeExisting = await tx.payment.findFirst({
        where: {
          bookingId,
          status: {in: [...openOrSettledPaymentStatuses]},
        },
        include: {allocations: true, attempts: {orderBy: {attemptNumber: 'desc'}, take: 1}},
      });
      if (activeExisting) {
        if (['CREATED', 'PENDING', 'PROCESSING'].includes(activeExisting.status) && activeExisting.attempts[0]) {
          const existingAttempt = activeExisting.attempts[0];
          const existingAdapter = activeExisting.gateway === 'VNPAY' ? this.vnpay : this.mock;
          const paymentUrl = existingAdapter.isConfigured()
            ? (
                await existingAdapter.createPaymentUrl({
                  gatewayOrderId: existingAttempt.gatewayOrderId,
                  attemptId: existingAttempt.id,
                  paymentId: activeExisting.id,
                  bookingCode: fresh.code,
                  amountVnd: BigInt(activeExisting.totalAmount.toString()),
                  currency: 'VND',
                  orderInfo: `Thanh toan don thue xe BonBon ${fresh.code}`,
                  ipAddr,
                  createdAt: existingAttempt.createdAt,
                  expiresAt: activeExisting.expiresAt,
                  returnUrl: this.config.get<string>('VNPAY_RETURN_URL') || '',
                  locale: body.locale,
                })
              ).paymentUrl
            : null;
          return this.formatCheckoutResponse(activeExisting, existingAttempt, totals, paymentUrl, true);
        }
        throw new ConflictException();
      }

      const paymentId = randomUUID();
      const attemptId = randomUUID();
      const paymentCode = generatePaymentCode();
      const gatewayOrderId = generateGatewayOrderId(paymentCode, 1);

      const gatewayResult = await adapter.createPaymentUrl({
        gatewayOrderId,
        attemptId,
        paymentId,
        bookingCode: fresh.code,
        amountVnd: totals.totalAmount,
        currency: 'VND',
        orderInfo: `Thanh toan don thue xe BonBon ${fresh.code}`,
        ipAddr,
        createdAt: now,
        expiresAt: fresh.paymentExpiresAt,
        returnUrl: this.config.get<string>('VNPAY_RETURN_URL') || '',
        locale: body.locale,
      });

      const allocations = buildAllocations(totals);
      const created = await tx.payment.create({
        data: {
          id: paymentId,
          bookingId,
          paymentCode,
          idempotencyKey,
          totalAmount: totals.totalAmount.toString(),
          paidAmount: '0',
          currency: 'VND',
          gateway: adapter.gateway,
          depositPolicyVersionId: fresh.price.depositPolicyVersionId,
          status: 'PENDING',
          expiresAt: fresh.paymentExpiresAt,
          allocations: {
            create: allocations.map((alloc) => ({
              id: randomUUID(),
              componentType: alloc.componentType,
              expectedAmount: alloc.expectedAmount.toString(),
              paidAmount: '0',
              status: alloc.status,
            })),
          },
          attempts: {
            create: {
              id: attemptId,
              attemptNumber: 1,
              gateway: adapter.gateway,
              gatewayOrderId,
              amount: totals.totalAmount.toString(),
              currency: 'VND',
              status: 'PENDING',
              requestPayload: gatewayResult.sanitizedRequestPayload as Prisma.InputJsonValue,
              paymentUrlExpiresAt: fresh.paymentExpiresAt,
            },
          },
        },
        include: {allocations: true, attempts: {orderBy: {attemptNumber: 'desc'}, take: 1}},
      });

      await this.audit.record(tx, {
        actorId: actor.accountId,
        correlationId,
        resourceType: 'payment',
        resourceId: paymentId,
        action: 'PAYMENT_CHECKOUT_CREATED',
        detail: {
          bookingId,
          paymentCode,
          gateway: adapter.gateway,
          totalAmount: totals.totalAmount.toString(),
          rentAmount: totals.rentAmount.toString(),
          depositAmount: totals.depositAmount.toString(),
        },
      });

      return this.formatCheckoutResponse(created, created.attempts[0], totals, gatewayResult.paymentUrl, false);
    });
  }

  private formatCheckoutResponse(
    payment: {
      id: string;
      bookingId: string;
      paymentCode: string;
      status: string;
      gateway: string;
      currency: string;
      totalAmount: Prisma.Decimal;
      paidAmount: Prisma.Decimal;
      expiresAt: Date;
      allocations: {
        componentType: string;
        expectedAmount: Prisma.Decimal;
        paidAmount: Prisma.Decimal;
        status: string;
      }[];
    },
    attempt: {
      id: string;
      attemptNumber: number;
      gatewayOrderId: string;
      status: string;
    },
    totals: {rentAmount: bigint; depositAmount: bigint; totalAmount: bigint; currency: 'VND'},
    paymentUrl: string | null,
    reused: boolean,
  ) {
    return {
      paymentId: payment.id,
      bookingId: payment.bookingId,
      paymentCode: payment.paymentCode,
      attemptId: attempt.id,
      attemptNumber: attempt.attemptNumber,
      gatewayOrderId: attempt.gatewayOrderId,
      gateway: payment.gateway,
      status: payment.status,
      currency: payment.currency,
      rentAmount: totals.rentAmount.toString(),
      depositAmount: totals.depositAmount.toString(),
      totalAmount: payment.totalAmount.toString(),
      paidAmount: payment.paidAmount.toString(),
      expiresAt: payment.expiresAt,
      paymentUrl,
      reused,
      allocations: payment.allocations.map((alloc) => ({
        componentType: alloc.componentType,
        expectedAmount: alloc.expectedAmount.toString(),
        paidAmount: alloc.paidAmount.toString(),
        status: alloc.status,
      })),
    };
  }
}
