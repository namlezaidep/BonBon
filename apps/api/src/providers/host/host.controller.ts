import {Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards} from '@nestjs/common';
import {ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiResponse, ApiTags} from '@nestjs/swagger';
import {CurrentUser} from '../../auth/access.decorators';
import type {Actor, ActorRequest} from '../../auth/access.guard';
import {HttpErrorDto} from '../../auth/auth.dto';
import {Roles, RolesGuard} from '../../roles/roles.module';
import {OptionalReviewReasonDto, ReviewDecisionDto} from '../provider-common';
import {
  AddHostDocumentDto,
  CreateHostVerificationDto,
  HostProfileResponseDto,
  RegisterHostDto,
  UpdateHostDto,
} from './host.dto';
import {HostService} from './host.service';

@ApiTags('c2c hosts')
@ApiBearerAuth()
@ApiResponse({status: 401, type: HttpErrorDto})
@Controller('hosts')
export class HostController {
  constructor(private readonly hosts: HostService) {}

  @Post('register')
  @ApiCreatedResponse({type: HostProfileResponseDto})
  @ApiResponse({status: 409, type: HttpErrorDto})
  register(@CurrentUser() actor: Actor, @Body() body: RegisterHostDto, @Req() req: ActorRequest) {
    return this.hosts.register(actor, body, req.correlationId);
  }

  @Get('me')
  @ApiOkResponse()
  me(@CurrentUser() actor: Actor) {
    return this.hosts.getMyHost(actor);
  }

  @Patch('me')
  @ApiOkResponse({type: HostProfileResponseDto})
  update(@CurrentUser() actor: Actor, @Body() body: UpdateHostDto, @Req() req: ActorRequest) {
    return this.hosts.updateMyHost(actor, body, req.correlationId);
  }

  @Get('me/verifications')
  @ApiOkResponse()
  listVerifications(@CurrentUser() actor: Actor) {
    return this.hosts.listMyVerifications(actor);
  }

  @Post('me/verifications')
  @ApiCreatedResponse()
  createVerification(
    @CurrentUser() actor: Actor,
    @Body() body: CreateHostVerificationDto,
    @Req() req: ActorRequest,
  ) {
    return this.hosts.createVerification(actor, body, req.correlationId);
  }

  @Post('me/verifications/:verificationId/documents')
  @ApiCreatedResponse()
  addDocument(
    @CurrentUser() actor: Actor,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Body() body: AddHostDocumentDto,
    @Req() req: ActorRequest,
  ) {
    return this.hosts.addDocument(actor, verificationId, body, req.correlationId);
  }

  @Post('me/verifications/:verificationId/submit')
  @ApiOkResponse()
  submitVerification(
    @CurrentUser() actor: Actor,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Req() req: ActorRequest,
  ) {
    return this.hosts.submitVerification(actor, verificationId, req.correlationId);
  }
}

@ApiTags('staff provider review')
@ApiBearerAuth()
@ApiResponse({status: 401, type: HttpErrorDto})
@ApiResponse({status: 403, type: HttpErrorDto})
@Controller('staff/host-verifications')
@UseGuards(RolesGuard)
@Roles('STAFF')
export class StaffHostVerificationController {
  constructor(private readonly hosts: HostService) {}

  @Get()
  @ApiOkResponse()
  list(@Query('status') status?: string) {
    return this.hosts.staffListVerifications(status);
  }

  @Get(':verificationId')
  @ApiOkResponse()
  detail(@Param('verificationId', ParseUUIDPipe) verificationId: string) {
    return this.hosts.staffGetVerificationDetail(verificationId);
  }

  @Post(':verificationId/review')
  @ApiOkResponse()
  startReview(
    @CurrentUser() actor: Actor,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Req() req: ActorRequest,
  ) {
    return this.hosts.staffStartReview(actor, verificationId, req.correlationId);
  }

  @Post(':verificationId/approve')
  @ApiOkResponse()
  approve(
    @CurrentUser() actor: Actor,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Body() body: OptionalReviewReasonDto,
    @Req() req: ActorRequest,
  ) {
    return this.hosts.staffDecide(actor, verificationId, 'APPROVED', body, req.correlationId);
  }

  @Post(':verificationId/reject')
  @ApiOkResponse()
  reject(
    @CurrentUser() actor: Actor,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Body() body: ReviewDecisionDto,
    @Req() req: ActorRequest,
  ) {
    return this.hosts.staffDecide(actor, verificationId, 'REJECTED', body, req.correlationId);
  }

  @Post(':verificationId/request-resubmission')
  @ApiOkResponse()
  requestResubmission(
    @CurrentUser() actor: Actor,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Body() body: ReviewDecisionDto,
    @Req() req: ActorRequest,
  ) {
    return this.hosts.staffDecide(actor, verificationId, 'NEEDS_RESUBMISSION', body, req.correlationId);
  }
}
