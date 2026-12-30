import {Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UploadedFile} from '@nestjs/common';
import {ApiBearerAuth, ApiTags} from '@nestjs/swagger';
import {CurrentUser} from '../auth/access.decorators';
import type {Actor, ActorRequest} from '../auth/access.guard';
import {
  CreateDeductionDto,
  InternalControlNoteDto,
  OpenDisputeDto,
  RecordPhoneAttemptDto,
  ResolveDisputeDto,
  ReviewDeductionDto,
  UploadEvidenceDto,
} from './deduction.dto';
import {EvidenceUpload} from '../incidents/evidence-storage';
import type {UploadedVehicleFile} from '../vehicles/vehicle-file';
import {DepositDeductionsService} from './deposit-deductions.service';

@ApiTags('Deposit Deductions & Disputes')
@ApiBearerAuth()
@Controller()
export class DepositDeductionsController {
  constructor(private readonly service: DepositDeductionsService) {}

  // --- Provider ---
  @Get('provider/deposit-deductions')
  providerList(@CurrentUser() actor: Actor) {
    return this.service.listProviderDeductions(actor);
  }

  @Post('provider/deposit-deductions')
  create(@CurrentUser() actor: Actor, @Body() body: CreateDeductionDto, @Req() req: ActorRequest) {
    return this.service.createProposal(actor, body, req.correlationId);
  }

  @Post('deposit-deductions/:id/evidence')
  @EvidenceUpload()
  uploadEvidence(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UploadEvidenceDto,
    @UploadedFile() file: UploadedVehicleFile | undefined,
    @Req() req: ActorRequest,
  ) {
    return this.service.uploadEvidence(actor, id, body, file, req.correlationId);
  }

  @Post('provider/deposit-deductions/:id/submit')
  submit(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: ActorRequest,
  ) {
    return this.service.submitProposal(actor, id, req.correlationId);
  }

  // --- Customer ---
  @Get('deposit-deductions/my')
  customerList(@CurrentUser() actor: Actor) {
    return this.service.listCustomerDeductions(actor);
  }

  @Post('deposit-deductions/:id/accept')
  accept(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: ActorRequest,
  ) {
    return this.service.acceptDeduction(actor, id, req.correlationId);
  }

  @Post('deposit-deductions/:id/dispute')
  dispute(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: OpenDisputeDto,
    @Req() req: ActorRequest,
  ) {
    return this.service.openDispute(actor, id, body, req.correlationId);
  }

  @Get('disputes/:id')
  disputeDetail(@CurrentUser() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getDisputeDetail(actor, id);
  }

  // --- Staff / Admin / Internal Control ---
  @Get('staff/deposit-deductions')
  staffDeductions(@CurrentUser() actor: Actor) {
    return this.service.listStaffDeductions(actor);
  }

  @Post('staff/deposit-deductions/:id/review')
  reviewDeduction(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReviewDeductionDto,
    @Req() req: ActorRequest,
  ) {
    return this.service.reviewDeduction(actor, id, body, req.correlationId);
  }

  @Get('staff/disputes')
  staffDisputes(@CurrentUser() actor: Actor) {
    return this.service.listDisputes(actor);
  }

  @Post('staff/disputes/:id/resolve')
  resolveDispute(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ResolveDisputeDto,
    @Req() req: ActorRequest,
  ) {
    return this.service.resolveDispute(actor, id, body, req.correlationId);
  }

  @Post('staff/disputes/:id/phone-attempts')
  recordPhone(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RecordPhoneAttemptDto,
    @Req() req: ActorRequest,
  ) {
    return this.service.recordDisputePhoneCall(actor, id, body, req.correlationId);
  }

  @Get('internal-control/sla')
  icSla(@CurrentUser() actor: Actor) {
    return this.service.slaSummary(actor);
  }

  @Post('internal-control/disputes/:id/notes')
  icNote(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: InternalControlNoteDto,
    @Req() req: ActorRequest,
  ) {
    return this.service.addInternalControlNote(actor, id, body, req.correlationId);
  }
}
