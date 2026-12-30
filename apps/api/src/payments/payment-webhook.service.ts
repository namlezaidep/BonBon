import {Injectable} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {AuditService} from '../audit/audit.module';
import {bookingTime, lockBookingVehicle} from '../bookings/booking-clock';
import {BookingLedger} from '../bookings/booking-ledger';
import {bookingTransition} from '../bookings/booking-state';
import {PrismaService} from '../database/prisma.module';
import {MockGatewayAdapter} from './gateways/mock/mock-gateway.adapter';
import {VNPAY_IPN_RESPONSE, VnpayAdapter} from './gateways/vnpay/vnpay.adapter';
import type {VerifiedGatewayEvent} from './payment.gateway.interface';
import {areAllAllocationsPaid, canTransitionPayment, type PaymentGateway} from './payment-state';

export interface WebhookOutcome {
  vnpayResponse: {RspCode: string; Message: string};
  processed: boolean;
  duplicate: boolean;
  paymentId?: string;
  paymentStatus?: string;
  bookingStatus?: string;
  exceptionType?: string;
  errorCode?: string;
}

@Injectable()
export class PaymentWebhookService {
  constructor(
    private readonly db: PrismaService,
    private readonly vnpay: VnpayAdapter,
    private readonly mock: MockGatewayAdapter,
    private readonly ledger: BookingLedger,
    private readonly audit: AuditService,
  ) {}

  async handleVnpayIpn(query: Record<string, unknown>, correlationId: string): Promise<WebhookOutcome> {
    const event = this.vnpay.verifyCallback(query);
    return this.processVerifiedEvent(event, correlationId);
  }

  async handleVnpayReturn(query: Record<string, unknown>, correlationId: string) {
    // Return URL is observation-only: NEVER updates payment status or confirms booking!
    const event = this.vnpay.verifyCallback(query);
    const attempt = event.gatewayOrderId
      ? await this.db.paymentAttempt.findUnique({
          where: {gatewayOrderId: event.gatewayOrderId},
          select: {paymentId: true, payment: {select: {bookingId: true, status: true}}},
        })
      : null;

    await this.db.paymentWebhookEvent
      .create({
        data: {
          id: randomUUID(),
          gateway: 'VNPAY',
          gatewayEventId: `return:${event.gatewayEventId}:${randomUUID()}`,
          gatewayOrderId: event.gatewayOrderId || null,
          paymentId: attempt?.paymentId ?? null,
          eventType: 'RETURN_OBSERVED',
          signatureValid: event.signatureValid,
          processingStatus: event.signatureValid ? 'PROCESSED' : 'REJECTED',
          responseCode: event.responseCode || null,
          errorCode: event.errorCode || null,
          rawSummary: event.sanitizedSummary as Prisma.InputJsonValue,
          processedAt: new Date(),
        },
      })
      .catch(() => undefined);

    return {
      observationOnly: true,
      paymentId: attempt?.paymentId ?? null,
      bookingId: attempt?.payment.bookingId ?? null,
      signatureValid: event.signatureValid,
      status: attempt?.payment.status ?? 'UNKNOWN',
      message: 'Trạng thái thanh toán chỉ được xác nhận bởi máy chủ thông qua IPN.',
    };
  }

  async handleMockIpn(
    payload: Record<string, unknown>,
    headers: Record<string, string | string[] | undefined>,
    correlationId: string,
  ): Promise<WebhookOutcome> {
    const event = this.mock.verifyCallback(payload, headers);
    return this.processVerifiedEvent(event, correlationId);
  }

  async processVerifiedEvent(
    event: VerifiedGatewayEvent,
    correlationId: string,
  ): Promise<WebhookOutcome> {
    // 1. Reject invalid signature immediately without modifying payment/booking
    if (!event.signatureValid) {
      const attempt = event.gatewayOrderId
        ? await this.db.paymentAttempt.findUnique({
            where: {gatewayOrderId: event.gatewayOrderId},
            select: {paymentId: true, payment: {select: {bookingId: true}}},
          })
        : null;
      const eventId = randomUUID();
      await this.db.$transaction(async (tx) => {
        await tx.paymentWebhookEvent.create({
          data: {
            id: eventId,
            gateway: event.gateway,
            gatewayEventId: `${event.gatewayEventId}:invalid:${randomUUID()}`,
            gatewayOrderId: event.gatewayOrderId || null,
            paymentId: attempt?.paymentId ?? null,
            eventType: 'IPN',
            signatureValid: false,
            processingStatus: 'REJECTED',
            responseCode: event.responseCode || null,
            errorCode: event.errorCode || 'INVALID_SIGNATURE',
            rawSummary: event.sanitizedSummary as Prisma.InputJsonValue,
            processedAt: new Date(),
          },
        });
        await tx.paymentException.create({
          data: {
            id: randomUUID(),
            paymentId: attempt?.paymentId ?? null,
            bookingId: attempt?.payment.bookingId ?? null,
            webhookEventId: eventId,
            exceptionType: 'INVALID_SIGNATURE',
            status: 'OPEN',
            gatewayTransactionId: event.gatewayTransactionId ?? null,
            summary: `Chữ ký IPN không hợp lệ từ ${event.gateway}`,
          },
        });
      });
      return {
        vnpayResponse: VNPAY_IPN_RESPONSE.INVALID_SIGNATURE,
        processed: false,
        duplicate: false,
        errorCode: event.errorCode || 'INVALID_SIGNATURE',
        exceptionType: 'INVALID_SIGNATURE',
      };
    }

    // 2. Reject merchant or amount parsing error
    if (event.errorCode === 'MERCHANT_MISMATCH' || event.errorCode === 'INVALID_AMOUNT') {
      const attempt = event.gatewayOrderId
        ? await this.db.paymentAttempt.findUnique({
            where: {gatewayOrderId: event.gatewayOrderId},
            select: {paymentId: true, amount: true, payment: {select: {bookingId: true}}},
          })
        : null;
      const exceptionType =
        event.errorCode === 'MERCHANT_MISMATCH' ? 'MERCHANT_MISMATCH' : 'AMOUNT_MISMATCH';
      await this.db.$transaction(async (tx) => {
        const eventId = randomUUID();
        await tx.paymentWebhookEvent.create({
          data: {
            id: eventId,
            gateway: event.gateway,
            gatewayEventId: `${event.gatewayEventId}:${event.errorCode}:${randomUUID()}`,
            gatewayOrderId: event.gatewayOrderId || null,
            paymentId: attempt?.paymentId ?? null,
            eventType: 'IPN',
            signatureValid: true,
            processingStatus: 'REJECTED',
            responseCode: event.responseCode || null,
            errorCode: event.errorCode,
            rawSummary: event.sanitizedSummary as Prisma.InputJsonValue,
            processedAt: new Date(),
          },
        });
        await tx.paymentException.create({
          data: {
            id: randomUUID(),
            paymentId: attempt?.paymentId ?? null,
            bookingId: attempt?.payment.bookingId ?? null,
            webhookEventId: eventId,
            exceptionType,
            status: 'OPEN',
            expectedAmount: attempt?.amount?.toString() ?? null,
            gatewayTransactionId: event.gatewayTransactionId ?? null,
            summary: `Dữ liệu IPN không khớp (${event.errorCode})`,
          },
        });
      });
      return {
        vnpayResponse:
          event.errorCode === 'INVALID_AMOUNT'
            ? VNPAY_IPN_RESPONSE.INVALID_AMOUNT
            : VNPAY_IPN_RESPONSE.UNKNOWN_ERROR,
        processed: false,
        duplicate: false,
        errorCode: event.errorCode,
        exceptionType,
      };
    }

    // 3. Look up attempt -> payment -> booking
    const attemptSeed = event.gatewayOrderId
      ? await this.db.paymentAttempt.findUnique({
          where: {gatewayOrderId: event.gatewayOrderId},
          select: {
            id: true,
            paymentId: true,
            payment: {select: {bookingId: true, booking: {select: {vehicleId: true}}}},
          },
        })
      : null;

    if (!attemptSeed) {
      await this.db.paymentWebhookEvent
        .create({
          data: {
            id: randomUUID(),
            gateway: event.gateway,
            gatewayEventId: `${event.gatewayEventId}:notfound:${randomUUID()}`,
            gatewayOrderId: event.gatewayOrderId || null,
            eventType: 'IPN',
            signatureValid: true,
            processingStatus: 'REJECTED',
            responseCode: event.responseCode || null,
            errorCode: 'ORDER_NOT_FOUND',
            rawSummary: event.sanitizedSummary as Prisma.InputJsonValue,
            processedAt: new Date(),
          },
        })
        .catch(() => undefined);
      return {
        vnpayResponse: VNPAY_IPN_RESPONSE.ORDER_NOT_FOUND,
        processed: false,
        duplicate: false,
        errorCode: 'ORDER_NOT_FOUND',
      };
    }

    // 4. Transactional processing under strict lock order: vehicle -> booking -> payment
    return this.db.$transaction(async (tx) => {
      await lockBookingVehicle(tx, attemptSeed.payment.booking.vehicleId);
      await tx.$queryRaw`SELECT id FROM booking WHERE id=${attemptSeed.payment.bookingId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM payment WHERE id=${attemptSeed.paymentId}::uuid FOR UPDATE`;

      // Idempotency guard via unique (gateway, gateway_event_id)
      const existingEvent = await tx.paymentWebhookEvent.findUnique({
        where: {
          gateway_gatewayEventId: {
            gateway: event.gateway,
            gatewayEventId: event.gatewayEventId,
          },
        },
      });
      if (existingEvent) {
        return {
          vnpayResponse: VNPAY_IPN_RESPONSE.ALREADY_CONFIRMED,
          processed: false,
          duplicate: true,
          paymentId: attemptSeed.paymentId,
        };
      }

      const webhookEventId = randomUUID();
      await tx.paymentWebhookEvent.create({
        data: {
          id: webhookEventId,
          gateway: event.gateway as PaymentGateway,
          gatewayEventId: event.gatewayEventId,
          gatewayOrderId: event.gatewayOrderId,
          paymentId: attemptSeed.paymentId,
          eventType: 'IPN',
          signatureValid: true,
          processingStatus: 'RECEIVED',
          responseCode: event.responseCode || null,
          rawSummary: event.sanitizedSummary as Prisma.InputJsonValue,
        },
      });

      const {now} = await bookingTime(tx);
      const payment = await tx.payment.findUniqueOrThrow({
        where: {id: attemptSeed.paymentId},
        include: {allocations: true},
      });
      const attempt = await tx.paymentAttempt.findUniqueOrThrow({where: {id: attemptSeed.id}});
      const booking = await tx.booking.findUniqueOrThrow({
        where: {id: payment.bookingId},
        include: {reservation: true},
      });

      // Duplicate transaction check on already-settled payment
      if (payment.status === 'SUCCEEDED') {
        const sameTxn =
          Boolean(event.gatewayTransactionId) &&
          attempt.gatewayTransactionId === event.gatewayTransactionId;
        if (!sameTxn && event.outcome === 'SUCCEEDED') {
          await tx.paymentException.create({
            data: {
              id: randomUUID(),
              paymentId: payment.id,
              bookingId: booking.id,
              webhookEventId,
              exceptionType: 'DUPLICATE_TRANSACTION',
              status: 'REFUND_REQUIRED',
              expectedAmount: payment.totalAmount.toString(),
              receivedAmount: event.amountVnd?.toString() ?? null,
              gatewayTransactionId: event.gatewayTransactionId ?? null,
              summary: 'Phát hiện giao dịch thanh toán thành công trùng lặp cho khoản đã thanh toán.',
            },
          });
          await tx.paymentWebhookEvent.update({
            where: {id: webhookEventId},
            data: {processingStatus: 'EXCEPTION', errorCode: 'DUPLICATE_TRANSACTION', processedAt: now},
          });
          return {
            vnpayResponse: VNPAY_IPN_RESPONSE.ALREADY_CONFIRMED,
            processed: false,
            duplicate: true,
            paymentId: payment.id,
            paymentStatus: payment.status,
            bookingStatus: booking.status,
            exceptionType: 'DUPLICATE_TRANSACTION',
          };
        }
        await tx.paymentWebhookEvent.update({
          where: {id: webhookEventId},
          data: {processingStatus: 'DUPLICATE', processedAt: now},
        });
        return {
          vnpayResponse: VNPAY_IPN_RESPONSE.ALREADY_CONFIRMED,
          processed: false,
          duplicate: true,
          paymentId: payment.id,
          paymentStatus: payment.status,
          bookingStatus: booking.status,
        };
      }

      // Currency verification
      if (event.currency && event.currency !== payment.currency) {
        await tx.paymentException.create({
          data: {
            id: randomUUID(),
            paymentId: payment.id,
            bookingId: booking.id,
            webhookEventId,
            exceptionType: 'CURRENCY_MISMATCH',
            status: 'OPEN',
            expectedAmount: payment.totalAmount.toString(),
            receivedAmount: event.amountVnd?.toString() ?? null,
            gatewayTransactionId: event.gatewayTransactionId ?? null,
            summary: `Đơn vị tiền tệ không khớp: nhận ${event.currency}, yêu cầu ${payment.currency}.`,
          },
        });
        if (!['EXPIRED', 'FAILED', 'REFUND_REQUIRED'].includes(payment.status)) {
          await tx.payment.update({
            where: {id: payment.id},
            data: {status: 'REQUIRES_RECONCILIATION'},
          });
        }
        await tx.paymentWebhookEvent.update({
          where: {id: webhookEventId},
          data: {processingStatus: 'EXCEPTION', errorCode: 'CURRENCY_MISMATCH', processedAt: now},
        });
        return {
          vnpayResponse: VNPAY_IPN_RESPONSE.INVALID_AMOUNT,
          processed: false,
          duplicate: false,
          paymentId: payment.id,
          exceptionType: 'CURRENCY_MISMATCH',
        };
      }

      const expectedTotal = BigInt(payment.totalAmount.toString());
      const paidAt = event.paidAt ?? now;

      // Late payment check: booking already EXPIRED, or deadline passed right now, or reservation released
      const pastDeadline =
        booking.status === 'EXPIRED' ||
        payment.status === 'EXPIRED' ||
        (booking.paymentExpiresAt !== null && now.getTime() > booking.paymentExpiresAt.getTime()) ||
        !booking.reservation ||
        booking.reservation.releasedAt !== null;

      const moneyArrived = event.outcome === 'SUCCEEDED' || event.outcome === 'PARTIAL';
      const receivedAmount =
        event.outcome === 'PARTIAL' && event.componentOutcomes
          ? event.componentOutcomes.reduce((sum, c) => sum + (c.status === 'SUCCEEDED' ? c.paidAmountVnd : 0n), 0n)
          : (event.amountVnd ?? expectedTotal);

      // The gateway contradicts a payment that is already closed. Its state is final, so the money is
      // recorded for Finance to return; it never confirms the booking.
      if (moneyArrived && (payment.status === 'FAILED' || (payment.status === 'REFUND_REQUIRED' && !pastDeadline))) {
        const exceptionType = pastDeadline ? 'LATE_PAYMENT_AFTER_EXPIRY' : 'DUPLICATE_TRANSACTION';
        await tx.paymentAttempt.update({
          where: {id: attempt.id},
          data: {
            status: event.outcome === 'SUCCEEDED' ? 'SUCCEEDED' : 'UNKNOWN',
            gatewayTransactionId: event.gatewayTransactionId ?? attempt.gatewayTransactionId,
            responseCode: event.responseCode,
            responsePayload: event.sanitizedSummary as Prisma.InputJsonValue,
            completedAt: now,
          },
        });
        await tx.paymentException.create({
          data: {
            id: randomUUID(),
            paymentId: payment.id,
            bookingId: booking.id,
            webhookEventId,
            exceptionType,
            status: 'REFUND_REQUIRED',
            expectedAmount: expectedTotal.toString(),
            receivedAmount: receivedAmount.toString(),
            gatewayTransactionId: event.gatewayTransactionId ?? null,
            summary: `Cổng báo có tiền sau khi giao dịch đã đóng (${payment.status}). KHÔNG xác nhận booking; chuyển Finance xử lý.`,
          },
        });
        await tx.paymentWebhookEvent.update({
          where: {id: webhookEventId},
          data: {processingStatus: 'EXCEPTION', errorCode: exceptionType, processedAt: now},
        });
        await this.audit.record(tx, {
          correlationId,
          resourceType: 'payment',
          resourceId: payment.id,
          action: 'PAYMENT_RECEIVED_AFTER_CLOSE',
          detail: {bookingId: booking.id, paymentStatus: payment.status, receivedAmount: receivedAmount.toString()},
        });
        return {
          vnpayResponse: VNPAY_IPN_RESPONSE.SUCCESS,
          processed: true,
          duplicate: false,
          paymentId: payment.id,
          paymentStatus: payment.status,
          bookingStatus: booking.status,
          exceptionType,
        };
      }

      // A late "failed" or "unknown" answer cannot undo what is already recorded.
      const wanted = event.outcome === 'FAILED' ? 'FAILED' : 'REQUIRES_RECONCILIATION';
      if (!moneyArrived && payment.status !== wanted && !canTransitionPayment(payment.status, wanted)) {
        await tx.paymentWebhookEvent.update({
          where: {id: webhookEventId},
          data: {processingStatus: 'PROCESSED', processedAt: now},
        });
        return {
          vnpayResponse: VNPAY_IPN_RESPONSE.SUCCESS,
          processed: false,
          duplicate: false,
          paymentId: payment.id,
          paymentStatus: payment.status,
          bookingStatus: booking.status,
        };
      }

      if (moneyArrived && pastDeadline) {
        // Expire booking first if it was still APPROVED_AWAITING_PAYMENT past deadline
        if (booking.status === 'APPROVED_AWAITING_PAYMENT' && booking.paymentExpiresAt && now > booking.paymentExpiresAt) {
          await this.expireBookingInline(tx, booking, correlationId);
        }
        await tx.paymentAttempt.update({
          where: {id: attempt.id},
          data: {
            status: event.outcome === 'SUCCEEDED' ? 'SUCCEEDED' : 'UNKNOWN',
            gatewayTransactionId: event.gatewayTransactionId ?? attempt.gatewayTransactionId,
            responseCode: event.responseCode,
            responsePayload: event.sanitizedSummary as Prisma.InputJsonValue,
            completedAt: now,
          },
        });
        if (payment.status !== 'REFUND_REQUIRED') {
          await tx.payment.update({
            where: {id: payment.id},
            data: {
              status: 'REFUND_REQUIRED',
              paidAmount: receivedAmount.toString(),
              expiredAt: payment.expiredAt ?? now,
              paidAt,
            },
          });
        }
        await tx.paymentException.create({
          data: {
            id: randomUUID(),
            paymentId: payment.id,
            bookingId: booking.id,
            webhookEventId,
            exceptionType: 'LATE_PAYMENT_AFTER_EXPIRY',
            status: 'REFUND_REQUIRED',
            expectedAmount: expectedTotal.toString(),
            receivedAmount: receivedAmount.toString(),
            gatewayTransactionId: event.gatewayTransactionId ?? null,
            summary:
              'Thanh toán thành công đến sau khi booking hết hạn hoặc lịch xe đã giải phóng. KHÔNG khôi phục booking; chuyển Finance xử lý.',
          },
        });
        await tx.paymentWebhookEvent.update({
          where: {id: webhookEventId},
          data: {processingStatus: 'EXCEPTION', errorCode: 'LATE_PAYMENT_AFTER_EXPIRY', processedAt: now},
        });
        await this.audit.record(tx, {
          correlationId,
          resourceType: 'payment',
          resourceId: payment.id,
          action: 'PAYMENT_LATE_AFTER_EXPIRY',
          detail: {
            bookingId: booking.id,
            receivedAmount: receivedAmount.toString(),
            gatewayTransactionId: event.gatewayTransactionId ?? null,
          },
        });
        return {
          vnpayResponse: VNPAY_IPN_RESPONSE.SUCCESS,
          processed: true,
          duplicate: false,
          paymentId: payment.id,
          paymentStatus: 'REFUND_REQUIRED',
          bookingStatus: booking.status === 'APPROVED_AWAITING_PAYMENT' ? 'EXPIRED' : booking.status,
          exceptionType: 'LATE_PAYMENT_AFTER_EXPIRY',
        };
      }

      // Handle timeout / unknown outcome
      if (event.outcome === 'UNKNOWN') {
        await tx.paymentAttempt.update({
          where: {id: attempt.id},
          data: {
            status: 'UNKNOWN',
            responseCode: event.responseCode,
            responsePayload: event.sanitizedSummary as Prisma.InputJsonValue,
          },
        });
        if (payment.status !== 'REQUIRES_RECONCILIATION') {
          await tx.payment.update({
            where: {id: payment.id},
            data: {status: 'REQUIRES_RECONCILIATION'},
          });
        }
        await tx.paymentException.create({
          data: {
            id: randomUUID(),
            paymentId: payment.id,
            bookingId: booking.id,
            webhookEventId,
            exceptionType: 'UNKNOWN_OUTCOME',
            status: 'OPEN',
            expectedAmount: expectedTotal.toString(),
            gatewayTransactionId: event.gatewayTransactionId ?? null,
            summary: 'Không xác định được kết quả giao dịch từ cổng thanh toán. Cần đối soát.',
          },
        });
        await tx.paymentWebhookEvent.update({
          where: {id: webhookEventId},
          data: {processingStatus: 'EXCEPTION', errorCode: 'UNKNOWN_OUTCOME', processedAt: now},
        });
        return {
          vnpayResponse: VNPAY_IPN_RESPONSE.UNKNOWN_ERROR,
          processed: true,
          duplicate: false,
          paymentId: payment.id,
          paymentStatus: 'REQUIRES_RECONCILIATION',
          bookingStatus: booking.status,
          exceptionType: 'UNKNOWN_OUTCOME',
        };
      }

      // Handle failed outcome
      if (event.outcome === 'FAILED') {
        await tx.paymentAttempt.update({
          where: {id: attempt.id},
          data: {
            status: 'FAILED',
            gatewayTransactionId: event.gatewayTransactionId ?? attempt.gatewayTransactionId,
            responseCode: event.responseCode,
            responsePayload: event.sanitizedSummary as Prisma.InputJsonValue,
            completedAt: now,
          },
        });
        await tx.paymentAllocation.updateMany({
          where: {paymentId: payment.id, status: 'PENDING'},
          data: {status: 'FAILED'},
        });
        await tx.payment.update({
          where: {id: payment.id},
          data: {status: 'FAILED'},
        });
        await tx.paymentWebhookEvent.update({
          where: {id: webhookEventId},
          data: {processingStatus: 'PROCESSED', processedAt: now},
        });
        await this.ledger.record(tx, booking, 'PAYMENT_FAILED', correlationId, {
          fromStatus: booking.status,
          reason: `Payment ${payment.paymentCode} failed (${event.responseCode})`,
        });
        return {
          vnpayResponse: VNPAY_IPN_RESPONSE.SUCCESS,
          processed: true,
          duplicate: false,
          paymentId: payment.id,
          paymentStatus: 'FAILED',
          bookingStatus: booking.status,
        };
      }

      // Handle component-level partial payment (B1.31–B1.35)
      if (event.outcome === 'PARTIAL' && event.componentOutcomes?.length) {
        let totalPaid = 0n;
        for (const outcome of event.componentOutcomes) {
          const alloc = payment.allocations.find((a) => a.componentType === outcome.componentType);
          if (!alloc) continue;
          const expected = BigInt(alloc.expectedAmount.toString());
          const clampedPaid = outcome.paidAmountVnd <= expected ? outcome.paidAmountVnd : expected;
          if (outcome.status === 'SUCCEEDED' && clampedPaid === expected) {
            await tx.paymentAllocation.update({
              where: {id: alloc.id},
              data: {
                status: 'SUCCEEDED',
                paidAmount: expected.toString(),
                gatewayTransactionId: outcome.gatewayTransactionId ?? event.gatewayTransactionId ?? null,
                paidAt,
              },
            });
            totalPaid += expected;
          } else if (outcome.status === 'FAILED') {
            await tx.paymentAllocation.update({
              where: {id: alloc.id},
              data: {status: 'FAILED', paidAmount: clampedPaid.toString()},
            });
            totalPaid += clampedPaid;
          }
        }
        const refreshedAllocs = await tx.paymentAllocation.findMany({where: {paymentId: payment.id}});
        const allPaid = areAllAllocationsPaid(refreshedAllocs);
        if (!allPaid) {
          await tx.paymentAttempt.update({
            where: {id: attempt.id},
            data: {
              status: 'FAILED',
              gatewayTransactionId: event.gatewayTransactionId ?? attempt.gatewayTransactionId,
              responseCode: event.responseCode,
              responsePayload: event.sanitizedSummary as Prisma.InputJsonValue,
              completedAt: now,
            },
          });
          await tx.payment.update({
            where: {id: payment.id},
            data: {status: 'PARTIALLY_PAID', paidAmount: totalPaid.toString()},
          });
          await tx.paymentException.create({
            data: {
              id: randomUUID(),
              paymentId: payment.id,
              bookingId: booking.id,
              webhookEventId,
              exceptionType: 'PARTIAL_PAYMENT',
              status: 'OPEN',
              expectedAmount: expectedTotal.toString(),
              receivedAmount: totalPaid.toString(),
              gatewayTransactionId: event.gatewayTransactionId ?? null,
              summary:
                'Chỉ một phần khoản thanh toán (tiền thuê hoặc tiền cọc) thành công. KHÔNG xác nhận booking.',
            },
          });
          await tx.paymentWebhookEvent.update({
            where: {id: webhookEventId},
            data: {processingStatus: 'EXCEPTION', errorCode: 'PARTIAL_PAYMENT', processedAt: now},
          });
          await this.ledger.record(tx, booking, 'PAYMENT_PARTIAL', correlationId, {
            fromStatus: booking.status,
            reason: `Partial payment ${payment.paymentCode}: ${totalPaid}/${expectedTotal} VND`,
          });
          return {
            vnpayResponse: VNPAY_IPN_RESPONSE.SUCCESS,
            processed: true,
            duplicate: false,
            paymentId: payment.id,
            paymentStatus: 'PARTIALLY_PAID',
            bookingStatus: booking.status,
            exceptionType: 'PARTIAL_PAYMENT',
          };
        }
      }

      // Full SUCCEEDED outcome — strictly verify exact amount!
      if (event.outcome === 'SUCCEEDED' && event.amountVnd !== expectedTotal) {
        const isOver = event.amountVnd !== undefined && event.amountVnd > expectedTotal;
        const exceptionType = isOver ? 'OVERPAYMENT' : 'AMOUNT_MISMATCH';
        await tx.paymentException.create({
          data: {
            id: randomUUID(),
            paymentId: payment.id,
            bookingId: booking.id,
            webhookEventId,
            exceptionType,
            status: isOver ? 'REFUND_REQUIRED' : 'OPEN',
            expectedAmount: expectedTotal.toString(),
            receivedAmount: event.amountVnd?.toString() ?? null,
            gatewayTransactionId: event.gatewayTransactionId ?? null,
            summary: `Số tiền thanh toán không khớp: yêu cầu ${expectedTotal} VND, nhận ${event.amountVnd?.toString() ?? 'N/A'} VND.`,
          },
        });
        await tx.paymentAttempt.update({
          where: {id: attempt.id},
          data: {
            status: 'UNKNOWN',
            gatewayTransactionId: event.gatewayTransactionId ?? attempt.gatewayTransactionId,
            responseCode: event.responseCode,
            responsePayload: event.sanitizedSummary as Prisma.InputJsonValue,
            completedAt: now,
          },
        });
        await tx.payment.update({
          where: {id: payment.id},
          data: {status: 'REQUIRES_RECONCILIATION'},
        });
        await tx.paymentWebhookEvent.update({
          where: {id: webhookEventId},
          data: {processingStatus: 'EXCEPTION', errorCode: exceptionType, processedAt: now},
        });
        return {
          vnpayResponse: VNPAY_IPN_RESPONSE.INVALID_AMOUNT,
          processed: false,
          duplicate: false,
          paymentId: payment.id,
          paymentStatus: 'REQUIRES_RECONCILIATION',
          bookingStatus: booking.status,
          exceptionType,
        };
      }

      // Apply full success atomically across attempt, both allocations, payment, and booking!
      await tx.paymentAttempt.update({
        where: {id: attempt.id},
        data: {
          status: 'SUCCEEDED',
          gatewayTransactionId: event.gatewayTransactionId ?? attempt.gatewayTransactionId,
          responseCode: event.responseCode,
          responsePayload: event.sanitizedSummary as Prisma.InputJsonValue,
          completedAt: now,
        },
      });
      for (const alloc of payment.allocations) {
        await tx.paymentAllocation.update({
          where: {id: alloc.id},
          data: {
            status: 'SUCCEEDED',
            paidAmount: alloc.expectedAmount.toString(),
            gatewayTransactionId: event.gatewayTransactionId ?? null,
            paidAt,
          },
        });
      }
      const updatedAllocs = await tx.paymentAllocation.findMany({where: {paymentId: payment.id}});
      if (!areAllAllocationsPaid(updatedAllocs)) {
        throw new Error('ALLOCATION_INVARIANT_BROKEN');
      }

      await tx.payment.update({
        where: {id: payment.id},
        data: {status: 'SUCCEEDED', paidAmount: expectedTotal.toString(), paidAt},
      });

      const targetBookingStatus = bookingTransition(booking.status, 'CONFIRM_PAYMENT');
      if (!targetBookingStatus) {
        // Booking not in APPROVED_AWAITING_PAYMENT -> exception, never force transition!
        await tx.paymentException.create({
          data: {
            id: randomUUID(),
            paymentId: payment.id,
            bookingId: booking.id,
            webhookEventId,
            exceptionType: 'SCHEDULE_CONFLICT_ON_PAYMENT',
            status: 'REFUND_REQUIRED',
            expectedAmount: expectedTotal.toString(),
            receivedAmount: expectedTotal.toString(),
            gatewayTransactionId: event.gatewayTransactionId ?? null,
            summary: `Booking đang ở trạng thái ${booking.status}, không thể chuyển CONFIRMED.`,
          },
        });
        await tx.paymentWebhookEvent.update({
          where: {id: webhookEventId},
          data: {processingStatus: 'EXCEPTION', errorCode: 'INVALID_BOOKING_STATE', processedAt: now},
        });
        return {
          vnpayResponse: VNPAY_IPN_RESPONSE.SUCCESS,
          processed: true,
          duplicate: false,
          paymentId: payment.id,
          paymentStatus: 'SUCCEEDED',
          bookingStatus: booking.status,
          exceptionType: 'SCHEDULE_CONFLICT_ON_PAYMENT',
        };
      }

      const confirmedBooking = await tx.booking.update({
        where: {id: booking.id},
        data: {status: targetBookingStatus},
      });
      await this.ledger.record(tx, confirmedBooking, 'CONFIRMED', correlationId, {
        fromStatus: booking.status,
        reason: `Verified payment ${payment.paymentCode}`,
      });
      await this.audit.record(tx, {
        correlationId,
        resourceType: 'payment',
        resourceId: payment.id,
        action: 'PAYMENT_SUCCEEDED_BOOKING_CONFIRMED',
        detail: {
          bookingId: booking.id,
          totalAmount: expectedTotal.toString(),
          gatewayTransactionId: event.gatewayTransactionId ?? null,
        },
      });
      await tx.paymentWebhookEvent.update({
        where: {id: webhookEventId},
        data: {processingStatus: 'PROCESSED', processedAt: now},
      });

      return {
        vnpayResponse: VNPAY_IPN_RESPONSE.SUCCESS,
        processed: true,
        duplicate: false,
        paymentId: payment.id,
        paymentStatus: 'SUCCEEDED',
        bookingStatus: confirmedBooking.status,
      };
    });
  }

  private async expireBookingInline(
    tx: Prisma.TransactionClient,
    booking: {id: string; status: string},
    correlationId: string,
  ) {
    const expired = await tx.$executeRaw`
      UPDATE booking SET status='EXPIRED', updated_at=clock_timestamp()
      WHERE id=${booking.id}::uuid AND status='APPROVED_AWAITING_PAYMENT'
        AND clock_status='READY' AND clock_timestamp()>payment_expires_at
    `;
    if (!expired) return;
    await tx.$executeRaw`
      UPDATE booking_reservation SET released_at=clock_timestamp()
      WHERE booking_id=${booking.id}::uuid AND released_at IS NULL
    `;
    const refreshed = await tx.booking.findUniqueOrThrow({where: {id: booking.id}});
    await this.ledger.record(tx, refreshed, 'EXPIRED', correlationId, {fromStatus: booking.status});
  }
}
