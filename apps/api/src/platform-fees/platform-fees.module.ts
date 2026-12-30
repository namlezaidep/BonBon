import {Module} from '@nestjs/common';
import {AuditModule} from '../audit/audit.module';
import {FinanceModule} from '../finance/finance.module';
import {RolesModule} from '../roles/roles.module';
import {PlatformFeesController} from './platform-fees.controller';
import {PlatformFeesService} from './platform-fees.service';

@Module({
  imports: [AuditModule, RolesModule, FinanceModule],
  providers: [PlatformFeesService],
  controllers: [PlatformFeesController],
  exports: [PlatformFeesService],
})
export class PlatformFeesModule {}
