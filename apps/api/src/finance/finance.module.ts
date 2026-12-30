import {Module} from '@nestjs/common';
import {FinanceLedgerService} from './finance-ledger.service';

@Module({
  providers: [FinanceLedgerService],
  exports: [FinanceLedgerService],
})
export class FinanceModule {}
