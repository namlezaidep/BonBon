import {Module} from '@nestjs/common';
import {AuditModule} from '../audit/audit.module';
import {NotificationsModule} from '../notifications/notifications.module';
import {RefundsModule} from '../refunds/refunds.module';
import {RolesModule} from '../roles/roles.module';
import {VehiclesModule} from '../vehicles/vehicles.module';
import {DepositDeductionsController} from './deposit-deductions.controller';
import {DepositDeductionsService} from './deposit-deductions.service';
import {DisputeSlaWorker} from './dispute-sla.worker';

@Module({
  imports: [AuditModule, RolesModule, VehiclesModule, NotificationsModule, RefundsModule],
  providers: [DepositDeductionsService, DisputeSlaWorker],
  controllers: [DepositDeductionsController],
  exports: [DepositDeductionsService, DisputeSlaWorker],
})
export class DepositDeductionsModule {}
