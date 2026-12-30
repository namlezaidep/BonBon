import {
  Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, StreamableFile, UploadedFile,
} from '@nestjs/common';
import {ApiBearerAuth, ApiOperation, ApiTags} from '@nestjs/swagger';
import type {Response} from 'express';
import {AuditModule} from '../audit/audit.module';
import {CurrentUser} from '../auth/access.decorators';
import type {Actor, ActorRequest} from '../auth/access.guard';
import {DepositDeductionsModule} from '../deposit-deductions/deposit-deductions.module';
import {NotificationsModule} from '../notifications/notifications.module';
import {RolesModule} from '../roles/roles.module';
import type {UploadedVehicleFile} from '../vehicles/vehicle-file';
import {VehiclesModule} from '../vehicles/vehicles.module';
import {DatabaseEvidenceStorage, EVIDENCE_STORAGE, EvidenceUpload} from './evidence-storage';
import {EvidenceService} from './evidence.service';
import {IncidentAccess} from './incident-access';
import {IncidentEscalationWorker} from './incident-escalation.worker';
import {IncidentFinanceService} from './incident-finance.service';
import {
  AssignDto, CaseEvidenceDto, ClaimStatusDto, CostRecordDto, CreateClaimDto, CreateIncidentDto, CreatePolicyDto, EditClaimDto, EditPolicyDto,
  EvidenceRequestDto, IncidentDeductionDto, IncidentQueryDto, IncidentStatusDto, PolicyEvidenceDto, ReleaseFlagDto, ResolutionDto, ReviewPolicyDto,
  SafetyFlagDto, SeverityDto, StatusFilterDto, SupplementIncidentDto, TriageDto,
} from './incident.dto';
import {IncidentsService} from './incidents.service';
import {InsuranceService} from './insurance.service';
import {VehicleSafetyService} from './vehicle-safety.service';

const Id = () => Param('id', ParseUUIDPipe);

@ApiTags('Incidents')
@ApiBearerAuth()
@Controller()
class IncidentsController {
  constructor(private readonly incidents: IncidentsService, private readonly evidence: EvidenceService, private readonly finance: IncidentFinanceService) {}

  @Post('incidents') @ApiOperation({summary: 'Báo sự cố; chỉ cần xe hoặc booking, loại và mức độ sơ bộ'})
  report(@CurrentUser() actor: Actor, @Body() body: CreateIncidentDto, @Req() req: ActorRequest) {return this.incidents.report(actor, body, req.correlationId);}
  @Get('incidents/my') mine(@CurrentUser() actor: Actor, @Query() query: IncidentQueryDto) {return this.incidents.list(actor, 'my', query);}
  @Get('provider/incidents') provider(@CurrentUser() actor: Actor, @Query() query: IncidentQueryDto) {return this.incidents.list(actor, 'provider', query);}
  @Get('staff/incidents') staff(@CurrentUser() actor: Actor, @Query() query: IncidentQueryDto) {return this.incidents.list(actor, 'staff', query);}
  @Get('finance/incidents') financeList(@CurrentUser() actor: Actor, @Query() query: IncidentQueryDto) {return this.incidents.list(actor, 'finance', query);}
  @Get('incidents/:id') detail(@CurrentUser() actor: Actor, @Id() id: string) {return this.incidents.detail(actor, id);}
  @Patch('incidents/:id')
  supplement(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: SupplementIncidentDto, @Req() req: ActorRequest) {return this.incidents.supplement(actor, id, body, req.correlationId);}
  @Post('incidents/:id/status')
  status(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: IncidentStatusDto, @Req() req: ActorRequest) {return this.incidents.changeStatus(actor, id, body, req.correlationId);}
  @Post('incidents/:id/triage')
  triage(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: TriageDto, @Req() req: ActorRequest) {return this.incidents.triage(actor, id, body, req.correlationId);}
  @Post('incidents/:id/severity')
  severity(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: SeverityDto, @Req() req: ActorRequest) {return this.incidents.changeSeverity(actor, id, body, req.correlationId);}
  @Get('incidents/:id/assignable') assignable(@CurrentUser() actor: Actor, @Id() id: string) {return this.incidents.assignable(actor, id);}
  @Post('incidents/:id/assignments')
  assign(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: AssignDto, @Req() req: ActorRequest) {return this.incidents.assign(actor, id, body, req.correlationId);}
  @Post('incidents/:id/evidence-requests')
  requestEvidence(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: EvidenceRequestDto, @Req() req: ActorRequest) {return this.incidents.requestEvidence(actor, id, body, req.correlationId);}
  @Post('incidents/:id/resolutions')
  resolve(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: ResolutionDto, @Req() req: ActorRequest) {return this.incidents.resolve(actor, id, body, req.correlationId);}

  @Post('incidents/:id/evidence') @EvidenceUpload()
  upload(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: CaseEvidenceDto, @UploadedFile() file: UploadedVehicleFile | undefined, @Req() req: ActorRequest) {
    return this.evidence.upload(actor, id, body, file, req.correlationId);
  }
  @Get('case-evidence/:id/content') @ApiOperation({summary: 'Tải bằng chứng sau khi kiểm tra quyền; mọi lượt tải được ghi audit'})
  async download(@CurrentUser() actor: Actor, @Id() id: string, @Req() req: ActorRequest, @Res({passthrough: true}) res: Response) {
    const file = await this.evidence.download(actor, id, req.correlationId);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    const extension = {'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'}[file.mimeType];
    return new StreamableFile(Buffer.from(file.content), {type: file.mimeType, disposition: `attachment; filename="evidence-${id}.${extension}"`});
  }

  @Get('incidents/:id/financials') financials(@CurrentUser() actor: Actor, @Id() id: string) {return this.finance.financials(actor, id);}
  @Post('incidents/:id/costs')
  cost(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: CostRecordDto, @Req() req: ActorRequest) {return this.finance.recordCost(actor, id, body, req.correlationId);}
  @Post('incidents/:id/deduction-proposals') @ApiOperation({summary: 'Tạo bản nháp trong quy trình khấu trừ cọc hiện có; không tự trừ tiền'})
  deduct(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: IncidentDeductionDto, @Req() req: ActorRequest) {return this.finance.proposeDeduction(actor, id, body, req.correlationId);}
}

@ApiTags('Vehicle Safety')
@ApiBearerAuth()
@Controller()
class VehicleSafetyController {
  constructor(private readonly safety: VehicleSafetyService) {}

  @Post('incidents/:id/safety-flags')
  create(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: SafetyFlagDto, @Req() req: ActorRequest) {return this.safety.create(actor, id, body, req.correlationId);}
  @Post('safety-flags/:id/state')
  state(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: SafetyFlagDto, @Req() req: ActorRequest) {return this.safety.updateState(actor, id, body, req.correlationId);}
  @Post('safety-flags/:id/release')
  release(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: ReleaseFlagDto, @Req() req: ActorRequest) {return this.safety.release(actor, id, body, req.correlationId);}
  @Get('vehicles/:id/incidents') history(@CurrentUser() actor: Actor, @Id() id: string) {return this.safety.vehicleHistory(actor, id);}
}

@ApiTags('Insurance')
@ApiBearerAuth()
@Controller()
class InsuranceController {
  constructor(private readonly insurance: InsuranceService) {}

  @Post('vehicles/:id/insurance-policies')
  create(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: CreatePolicyDto, @Req() req: ActorRequest) {return this.insurance.createPolicy(actor, id, body, req.correlationId);}
  @Get('vehicles/:id/insurance-policies') vehicle(@CurrentUser() actor: Actor, @Id() id: string) {return this.insurance.vehiclePolicies(actor, id);}
  @Get('insurance-policies') queue(@CurrentUser() actor: Actor, @Query() query: StatusFilterDto) {return this.insurance.policyQueue(actor, query.status);}
  @Patch('insurance-policies/:id')
  edit(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: EditPolicyDto, @Req() req: ActorRequest) {return this.insurance.editPolicy(actor, id, body, req.correlationId);}
  @Post('insurance-policies/:id/documents') @EvidenceUpload()
  upload(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: PolicyEvidenceDto, @UploadedFile() file: UploadedVehicleFile | undefined, @Req() req: ActorRequest) {
    return this.insurance.uploadPolicyDocument(actor, id, body, file, req.correlationId);
  }
  @Post('insurance-policies/:id/review')
  review(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: ReviewPolicyDto, @Req() req: ActorRequest) {return this.insurance.reviewPolicy(actor, id, body, req.correlationId);}

  @Post('incidents/:id/claims')
  createClaim(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: CreateClaimDto, @Req() req: ActorRequest) {return this.insurance.createClaim(actor, id, body, req.correlationId);}
  @Get('insurance-claims') claims(@CurrentUser() actor: Actor, @Query() query: StatusFilterDto) {return this.insurance.claims(actor, query.status);}
  @Get('insurance-claims/:id') claim(@CurrentUser() actor: Actor, @Id() id: string) {return this.insurance.claim(actor, id);}
  @Patch('insurance-claims/:id')
  editClaim(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: EditClaimDto, @Req() req: ActorRequest) {return this.insurance.editClaim(actor, id, body, req.correlationId);}
  @Post('insurance-claims/:id/status')
  claimStatus(@CurrentUser() actor: Actor, @Id() id: string, @Body() body: ClaimStatusDto, @Req() req: ActorRequest) {return this.insurance.changeClaim(actor, id, body, req.correlationId);}
}

@Module({
  imports: [AuditModule, RolesModule, VehiclesModule, NotificationsModule, DepositDeductionsModule],
  controllers: [IncidentsController, VehicleSafetyController, InsuranceController],
  providers: [
    IncidentAccess, IncidentsService, EvidenceService, VehicleSafetyService, InsuranceService, IncidentFinanceService, IncidentEscalationWorker,
    {provide: EVIDENCE_STORAGE, useClass: DatabaseEvidenceStorage},
  ],
  exports: [IncidentEscalationWorker],
})
export class IncidentsModule {}
