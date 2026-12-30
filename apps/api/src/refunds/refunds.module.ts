import {Module} from '@nestjs/common';
import {AuditModule} from '../audit/audit.module';
import {NotificationsModule} from '../notifications/notifications.module';
import {RolesModule} from '../roles/roles.module';
import {MockRefundGateway} from './mock-refund.gateway';
import {RefundsController} from './refunds.controller';
import {RefundsService} from './refunds.service';

@Module({
  imports: [AuditModule, RolesModule, NotificationsModule],
  providers: [MockRefundGateway, RefundsService],
  controllers: [RefundsController],
  exports: [RefundsService],
})
export class RefundsModule {}
