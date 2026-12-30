import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {ApiBearerAuth, ApiTags} from '@nestjs/swagger';
import {CurrentUser, Public} from '../auth/access.decorators';
import type {Actor, ActorRequest} from '../auth/access.guard';
import {PaymentCheckoutService} from './payment-checkout.service';
import {
  CheckoutBookingDto,
  ExceptionListQueryDto,
  PaymentListQueryDto,
  ResolveReconciliationDto,
  SimulateMockPaymentDto,
} from './payment.dto';
import {PaymentReconciliationService} from './payment-reconciliation.service';
import {PaymentWebhookService} from './payment-webhook.service';
import {PaymentsService} from './payments.service';

@ApiTags('Payments')
@Controller()
export class PaymentsController {
  constructor(
    private readonly checkoutService: PaymentCheckoutService,
    private readonly payments: PaymentsService,
    private readonly webhooks: PaymentWebhookService,
    private readonly reconciliation: PaymentReconciliationService,
  ) {}

  // --- Customer endpoints ---

  @ApiBearerAuth()
  @Post('bookings/:bookingId/checkout')
  checkout(
    @CurrentUser() actor: Actor,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Body() body: CheckoutBookingDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: ActorRequest,
  ) {
    // Not taken from X-Forwarded-For: any caller can write that header until a trusted proxy is configured.
    const ipAddr = request.ip || '127.0.0.1';
    return this.checkoutService.checkout(
      actor,
      bookingId,
      body,
      request.correlationId,
      ipAddr,
      idempotencyKey,
    );
  }

  @ApiBearerAuth()
  @Get('bookings/:bookingId/payments')
  listByBooking(
    @CurrentUser() actor: Actor,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Req() request: ActorRequest,
  ) {
    return this.payments.listByBooking(actor, bookingId, request.correlationId);
  }

  @ApiBearerAuth()
  @Get('payments/mock/:attemptId')
  getMockAttempt(
    @CurrentUser() actor: Actor,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
  ) {
    return this.payments.getMockAttemptForCustomer(actor, attemptId);
  }

  @ApiBearerAuth()
  @Post('payments/mock/:attemptId/simulate')
  @HttpCode(200)
  simulateMock(
    @CurrentUser() actor: Actor,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() body: SimulateMockPaymentDto,
    @Req() request: ActorRequest,
  ) {
    return this.payments.simulateMockPayment(actor, attemptId, body, request.correlationId);
  }

  @ApiBearerAuth()
  @Get('payments/:paymentId')
  detail(
    @CurrentUser() actor: Actor,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
  ) {
    return this.payments.getPayment(actor, paymentId);
  }

  @ApiBearerAuth()
  @Get('payments/:paymentId/status')
  status(
    @CurrentUser() actor: Actor,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
  ) {
    return this.payments.getStatus(actor, paymentId);
  }

  // --- Gateway callbacks (authenticated by HMAC signature, not JWT) ---

  @Public()
  @Get('payments/vnpay/return')
  vnpayReturn(@Query() query: Record<string, unknown>, @Req() request: ActorRequest) {
    return this.webhooks.handleVnpayReturn(query, request.correlationId);
  }

  @Public()
  @Get('payments/vnpay/ipn')
  @HttpCode(200)
  async vnpayIpn(@Query() query: Record<string, unknown>, @Req() request: ActorRequest) {
    const result = await this.webhooks.handleVnpayIpn(query, request.correlationId);
    return result.vnpayResponse;
  }

  @Public()
  @Post('payments/mock/ipn')
  @HttpCode(200)
  mockIpn(
    @Body() body: Record<string, unknown>,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Req() request: ActorRequest,
  ) {
    return this.webhooks.handleMockIpn(body, headers, request.correlationId);
  }

  // --- Finance / Staff endpoints ---

  @ApiBearerAuth()
  @Get('staff/payments')
  staffList(@CurrentUser() actor: Actor, @Query() query: PaymentListQueryDto) {
    return this.reconciliation.listPayments(actor, query);
  }

  @ApiBearerAuth()
  @Get('staff/payments/:paymentId')
  staffDetail(
    @CurrentUser() actor: Actor,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
  ) {
    return this.reconciliation.paymentDetail(actor, paymentId);
  }

  @ApiBearerAuth()
  @Get('staff/payment-exceptions')
  staffExceptions(@CurrentUser() actor: Actor, @Query() query: ExceptionListQueryDto) {
    return this.reconciliation.listExceptions(actor, query);
  }

  @ApiBearerAuth()
  @Get('staff/payment-reconciliation')
  staffReconciliation(@CurrentUser() actor: Actor) {
    return this.reconciliation.reconciliationOverview(actor);
  }

  @ApiBearerAuth()
  @Post('staff/payment-reconciliation/:paymentId/resolve')
  staffResolve(
    @CurrentUser() actor: Actor,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() body: ResolveReconciliationDto,
    @Req() request: ActorRequest,
  ) {
    return this.reconciliation.resolve(actor, paymentId, body, request.correlationId);
  }
}
