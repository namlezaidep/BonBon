import {Module} from '@nestjs/common';
import {AuditModule} from '../audit/audit.module';
import {BookingClock} from './booking-clock';
import {BookingLedger} from './booking-ledger';

@Module({
  imports: [AuditModule],
  providers: [BookingClock, BookingLedger],
  exports: [BookingClock, BookingLedger],
})
export class BookingClockModule {}
