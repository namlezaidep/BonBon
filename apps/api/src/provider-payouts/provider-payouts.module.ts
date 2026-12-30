import {Module} from '@nestjs/common';
import {AuditModule} from '../audit/audit.module';
import {FinanceModule} from '../finance/finance.module';
import {RolesModule} from '../roles/roles.module';
import {MockPayoutGateway} from './mock-payout.gateway';
import {ProviderPayoutsController} from './provider-payouts.controller';
import {ProviderPayoutsService} from './provider-payouts.service';

@Module({
  imports: [AuditModule, RolesModule, FinanceModule],
  providers: [MockPayoutGateway, ProviderPayoutsService],
  controllers: [ProviderPayoutsController],
  exports: [ProviderPayoutsService],
})
export class ProviderPayoutsModule {}
