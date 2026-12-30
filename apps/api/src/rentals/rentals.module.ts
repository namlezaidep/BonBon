import {Module} from '@nestjs/common';
import {AuditModule} from '../audit/audit.module';
import {BookingClockModule} from '../bookings/booking-clock.module';
import {PlatformFeesModule} from '../platform-fees/platform-fees.module';
import {ProviderPayoutsModule} from '../provider-payouts/provider-payouts.module';
import {RolesModule} from '../roles/roles.module';
import {VehiclesModule} from '../vehicles/vehicles.module';
import {RentalsController} from './rentals.controller';
import {RentalsService} from './rentals.service';

@Module({
  imports: [AuditModule, BookingClockModule, VehiclesModule, RolesModule, PlatformFeesModule, ProviderPayoutsModule],
  providers: [RentalsService],
  controllers: [RentalsController],
  exports: [RentalsService],
})
export class RentalsModule {}
