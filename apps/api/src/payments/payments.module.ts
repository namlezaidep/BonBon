import {Module} from '@nestjs/common';
import {AuditModule} from '../audit/audit.module';
import {BookingClockModule} from '../bookings/booking-clock.module';
import {RolesModule} from '../roles/roles.module';
import {MockGatewayAdapter} from './gateways/mock/mock-gateway.adapter';
import {VnpayAdapter} from './gateways/vnpay/vnpay.adapter';
import {PaymentCheckoutService} from './payment-checkout.service';
import {PaymentReconciliationService} from './payment-reconciliation.service';
import {PaymentWebhookService} from './payment-webhook.service';
import {PaymentsController} from './payments.controller';
import {PaymentsService} from './payments.service';

@Module({
  imports: [AuditModule, RolesModule, BookingClockModule],
  providers: [
    VnpayAdapter,
    MockGatewayAdapter,
    PaymentCheckoutService,
    PaymentWebhookService,
    PaymentReconciliationService,
    PaymentsService,
  ],
  controllers: [PaymentsController],
  exports: [PaymentsService, PaymentWebhookService, MockGatewayAdapter, VnpayAdapter],
})
export class PaymentsModule {}
