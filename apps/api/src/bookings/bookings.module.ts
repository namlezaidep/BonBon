import {Body,Controller,Get,Module,Param,ParseUUIDPipe,Post,Query,Req} from '@nestjs/common';
import {ApiBearerAuth,ApiTags} from '@nestjs/swagger';
import {AuditModule} from '../audit/audit.module';
import {CurrentUser} from '../auth/access.decorators';
import type {Actor,ActorRequest} from '../auth/access.guard';
import {PricingModule} from '../pricing/pricing.module';
import {RentalPoliciesModule} from '../rental-policies/rental-policies.module';
import {RolesModule} from '../roles/roles.module';
import {SearchModule} from '../search/search.module';
import {VehiclesModule} from '../vehicles/vehicles.module';
import {BookingClockModule} from './booking-clock.module';
import {BookingListDto,CreateBookingDto,RejectBookingDto} from './booking.dto';
import {BookingsService} from './bookings.service';

@ApiTags('Booking')
@ApiBearerAuth()
@Controller('bookings')
class CustomerBookingController {
  constructor(private readonly bookings:BookingsService) {}

  @Post()
  create(@CurrentUser() actor:Actor,@Body() body:CreateBookingDto,@Req() request:ActorRequest) {
    return this.bookings.create(actor,body,request.correlationId);
  }

  @Get('eligibility')
  eligibility(@CurrentUser() actor:Actor) {return this.bookings.eligibility(actor);}

  @Get('my')
  my(@CurrentUser() actor:Actor,@Query() query:BookingListDto) {return this.bookings.list(actor,'customer',query);}

  @Get(':id')
  detail(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Req() request:ActorRequest) {
    return this.bookings.detail(actor,id,'customer',request.correlationId);
  }

  @Post(':id/cancel')
  cancel(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Req() request:ActorRequest) {
    return this.bookings.decide(actor,id,'CANCEL',request.correlationId);
  }
}

@ApiTags('Provider Booking')
@ApiBearerAuth()
@Controller('provider/bookings')
class ProviderBookingController {
  constructor(private readonly bookings:BookingsService) {}

  @Get()
  list(@CurrentUser() actor:Actor,@Query() query:BookingListDto) {return this.bookings.list(actor,'provider',query);}

  @Get(':id')
  detail(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Req() request:ActorRequest) {
    return this.bookings.detail(actor,id,'provider',request.correlationId);
  }

  @Post(':id/approve')
  approve(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Req() request:ActorRequest) {
    return this.bookings.decide(actor,id,'APPROVE',request.correlationId);
  }

  @Post(':id/reject')
  reject(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() body:RejectBookingDto,@Req() request:ActorRequest) {
    return this.bookings.decide(actor,id,'REJECT',request.correlationId,body.reason);
  }
}

@ApiTags('Staff Booking')
@ApiBearerAuth()
@Controller('staff/bookings')
class StaffBookingController {
  constructor(private readonly bookings:BookingsService) {}

  @Get()
  list(@CurrentUser() actor:Actor,@Query() query:BookingListDto) {return this.bookings.list(actor,'staff',query);}

  @Get(':id')
  detail(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Req() request:ActorRequest) {
    return this.bookings.detail(actor,id,'staff',request.correlationId);
  }
}

@Module({
  imports:[PricingModule,SearchModule,RentalPoliciesModule,VehiclesModule,AuditModule,RolesModule,BookingClockModule],
  providers:[BookingsService],
  controllers:[CustomerBookingController,ProviderBookingController,StaffBookingController],
})
export class BookingsModule {}
