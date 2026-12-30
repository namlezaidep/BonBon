import {Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Post, Put, Req} from '@nestjs/common';
import {ApiTags} from '@nestjs/swagger';
import {AuditModule} from '../audit/audit.module';
import {CurrentUser, Public} from '../auth/access.decorators';
import type {Actor, ActorRequest} from '../auth/access.guard';
import {RolesModule} from '../roles/roles.module';
import {SearchModule} from '../search/search.module';
import {VehiclesModule} from '../vehicles/vehicles.module';
import {EditPolicyDto, PolicyDraftDto, PolicyVersionDto, ReviewPolicyDto} from './policy.dto';
import {RentalPoliciesService} from './rental-policies.service';

@ApiTags('Rental policies')
@Controller()
class RentalPoliciesController {
  constructor(private readonly policies: RentalPoliciesService) {}

  @Public()
  @Get('vehicles/:vehicleId/policies')
  list(@Param('vehicleId',ParseUUIDPipe) vehicleId: string) {
    return this.policies.publicPolicies(vehicleId);
  }

  @Get('vehicles/:vehicleId/policies/manage')
  manage(@CurrentUser() actor: Actor,@Param('vehicleId',ParseUUIDPipe) vehicleId: string) {
    return this.policies.management(actor,vehicleId);
  }

  @Post('vehicles/:vehicleId/policies')
  create(@CurrentUser() actor: Actor,@Param('vehicleId',ParseUUIDPipe) vehicleId: string,
    @Body() body: PolicyDraftDto,@Req() request: ActorRequest) {
    return this.policies.create(actor,vehicleId,body,request.correlationId);
  }

  @Post('staff/rental-policies/platform')
  createPlatform(@CurrentUser() actor: Actor,@Body() body: PolicyDraftDto,@Req() request: ActorRequest) {
    return this.policies.create(actor,null,body,request.correlationId);
  }

  @Get('staff/rental-policies')
  queue(@CurrentUser() actor: Actor) {
    return this.policies.queue(actor);
  }

  @Put('policies/:id')
  edit(@CurrentUser() actor: Actor,@Param('id',ParseUUIDPipe) id: string,
    @Body() body: EditPolicyDto,@Req() request: ActorRequest) {
    return this.policies.edit(actor,id,body,request.correlationId);
  }

  @Post('policies/:id/submit')
  submit(@CurrentUser() actor: Actor,@Param('id',ParseUUIDPipe) id: string,
    @Body() body: PolicyVersionDto,@Req() request: ActorRequest) {
    return this.policies.submit(actor,id,body.version,request.correlationId);
  }

  @Delete('policies/:id')
  retire(@CurrentUser() actor: Actor,@Param('id',ParseUUIDPipe) id: string,
    @Body() body: PolicyVersionDto,@Req() request: ActorRequest) {
    return this.policies.retire(actor,id,body.version,request.correlationId);
  }

  @Post('staff/rental-policies/:id/review')
  review(@CurrentUser() actor: Actor,@Param('id',ParseUUIDPipe) id: string,
    @Body() body: ReviewPolicyDto,@Req() request: ActorRequest) {
    return this.policies.review(actor,id,body,request.correlationId);
  }
}

@Module({
  imports:[VehiclesModule,RolesModule,AuditModule,SearchModule],
  controllers:[RentalPoliciesController],
  providers:[RentalPoliciesService],
  exports:[RentalPoliciesService],
})
export class RentalPoliciesModule {}
