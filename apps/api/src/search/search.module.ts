import {Module} from '@nestjs/common';
import {BookingSchedule,BookingScheduleModule} from '../bookings/booking-schedule.module';
import {RENTAL_SCHEDULE} from './availability';
import {SearchService} from './search.service';

@Module({
  imports: [BookingScheduleModule],
  providers: [SearchService, {provide: RENTAL_SCHEDULE, useExisting: BookingSchedule}],
  exports: [SearchService],
})
export class SearchModule {}
