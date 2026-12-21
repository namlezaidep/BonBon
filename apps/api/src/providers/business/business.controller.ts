import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiResponse, ApiTags} from '@nestjs/swagger';
import type {BusinessCapability} from '@bonbon/shared';
import {CurrentUser} from '../../auth/access.decorators';
import type {Actor, ActorRequest} from '../../auth/access.guard';
import {HttpErrorDto} from '../../auth/auth.dto';
import {Roles, RolesGuard} from '../../roles/roles.module';
import {OptionalReviewReasonDto, ReviewDecisionDto} from '../provider-common';
import {BranchService} from './branch.service';
import {
  AddBusinessDocumentDto,
  AssignBranchPositionDto,
  ChangeAssignmentPositionDto,
  CreateBranchDto,
  CreateBusinessVerificationDto,
  DeactivateBranchDto,
  EmployeeActionReasonDto,
  InviteEmployeeDto,
  RegisterBusinessDto,
  RespondInvitationDto,
  SetOwnerFlagDto,
  UpdateBranchDto,
  UpdateBusinessDto,
} from './business.dto';
import {BusinessService} from './business.service';
import {EmployeeService} from './employee.service';

const ALLOWED_CAPABILITIES = new Set<string>([
  'business:read',
  'business:update',
  'business:manage_owners',
  'branch:read',
  'branch:manage',
  'employee:read',
  'employee:manage_business',
  'employee:manage_branch',
  'employee:grant_owner',
  'vehicle:read',
  'vehicle:create_or_submit',
  'vehicle:update_existing',
  'vehicle:track_status',
  'vehicle:allocate',
  'vehicle:transfer_branch',
  'booking:read',
  'booking:process',
  'handover:read',
  'handover:record',
  'finance:modify',
  'refund:approve',
]);

@ApiTags('b2c businesses')
@ApiBearerAuth()
@ApiResponse({status: 401, type: HttpErrorDto})
@ApiResponse({status: 403, type: HttpErrorDto})
@Controller('businesses')
export class BusinessController {
  constructor(
    private readonly businesses: BusinessService,
    private readonly branches: BranchService,
    private readonly employees: EmployeeService,
  ) {}

  @Post()
  @ApiCreatedResponse()
  @ApiResponse({status: 409, type: HttpErrorDto})
  register(@CurrentUser() actor: Actor, @Body() body: RegisterBusinessDto, @Req() req: ActorRequest) {
    return this.businesses.register(actor, body, req.correlationId);
  }

  @Get()
  @ApiOkResponse()
  listMine(@CurrentUser() actor: Actor) {
    return this.businesses.listMyBusinesses(actor);
  }

  @Get(':businessId')
  @ApiOkResponse()
  detail(@CurrentUser() actor: Actor, @Param('businessId', ParseUUIDPipe) businessId: string) {
    return this.businesses.getBusiness(actor, businessId);
  }

  @Patch(':businessId')
  @ApiOkResponse()
  update(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Body() body: UpdateBusinessDto,
    @Req() req: ActorRequest,
  ) {
    return this.businesses.updateBusiness(actor, businessId, body, req.correlationId);
  }

  @Post(':businessId/verifications')
  @ApiCreatedResponse()
  createVerification(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Body() body: CreateBusinessVerificationDto,
    @Req() req: ActorRequest,
  ) {
    return this.businesses.createVerification(actor, businessId, body, req.correlationId);
  }

  @Post(':businessId/verifications/:verificationId/documents')
  @ApiCreatedResponse()
  addDocument(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Body() body: AddBusinessDocumentDto,
    @Req() req: ActorRequest,
  ) {
    return this.businesses.addDocument(actor, businessId, verificationId, body, req.correlationId);
  }

  @Post(':businessId/verifications/:verificationId/submit')
  @ApiOkResponse()
  submitVerification(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Req() req: ActorRequest,
  ) {
    return this.businesses.submitVerification(actor, businessId, verificationId, req.correlationId);
  }

  // --- Branches (B1.10) ---

  @Post(':businessId/branches')
  @ApiCreatedResponse()
  createBranch(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Body() body: CreateBranchDto,
    @Req() req: ActorRequest,
  ) {
    return this.branches.create(actor, businessId, body, req.correlationId);
  }

  @Get(':businessId/branches')
  @ApiOkResponse()
  listBranches(@CurrentUser() actor: Actor, @Param('businessId', ParseUUIDPipe) businessId: string) {
    return this.branches.list(actor, businessId);
  }

  @Get(':businessId/branches/:branchId')
  @ApiOkResponse()
  getBranch(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
  ) {
    return this.branches.detail(actor, businessId, branchId);
  }

  @Patch(':businessId/branches/:branchId')
  @ApiOkResponse()
  updateBranch(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() body: UpdateBranchDto,
    @Req() req: ActorRequest,
  ) {
    return this.branches.update(actor, businessId, branchId, body, req.correlationId);
  }

  @Post(':businessId/branches/:branchId/deactivate')
  @ApiOkResponse()
  deactivateBranch(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() body: DeactivateBranchDto,
    @Req() req: ActorRequest,
  ) {
    return this.branches.deactivate(actor, businessId, branchId, body, req.correlationId);
  }

  @Get(':businessId/branches/:branchId/permissions/check')
  @ApiOkResponse()
  checkPermission(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query('capability') capability: string,
  ) {
    if (!ALLOWED_CAPABILITIES.has(capability)) throw new BadRequestException();
    return this.employees.checkBranchPermission(actor, businessId, branchId, capability as BusinessCapability);
  }

  // --- Employees & Invitations (B1.9, B1.12) ---

  @Get(':businessId/employees')
  @ApiOkResponse()
  listEmployees(@CurrentUser() actor: Actor, @Param('businessId', ParseUUIDPipe) businessId: string) {
    return this.employees.listEmployees(actor, businessId);
  }

  @Get(':businessId/employees/history')
  @ApiOkResponse()
  listRoleHistory(@CurrentUser() actor: Actor, @Param('businessId', ParseUUIDPipe) businessId: string) {
    return this.employees.listRoleHistory(actor, businessId);
  }

  @Get(':businessId/invitations')
  @ApiOkResponse()
  listInvitations(@CurrentUser() actor: Actor, @Param('businessId', ParseUUIDPipe) businessId: string) {
    return this.employees.listInvitations(actor, businessId);
  }

  @Post(':businessId/invitations')
  @ApiCreatedResponse()
  invite(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Body() body: InviteEmployeeDto,
    @Req() req: ActorRequest,
  ) {
    return this.employees.invite(actor, businessId, body, req.correlationId);
  }

  @Post(':businessId/employees/:employeeId/assignments')
  @ApiCreatedResponse()
  assignPosition(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Body() body: AssignBranchPositionDto,
    @Req() req: ActorRequest,
  ) {
    return this.employees.assignBranchPosition(actor, businessId, employeeId, body, req.correlationId);
  }

  @Patch(':businessId/employees/:employeeId/assignments/:assignmentId')
  @ApiOkResponse()
  changePosition(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
    @Body() body: ChangeAssignmentPositionDto,
    @Req() req: ActorRequest,
  ) {
    return this.employees.changeAssignmentPosition(
      actor,
      businessId,
      employeeId,
      assignmentId,
      body,
      req.correlationId,
    );
  }

  @Post(':businessId/employees/:employeeId/assignments/:assignmentId/revoke')
  @ApiOkResponse()
  revokeAssignment(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
    @Body() body: EmployeeActionReasonDto,
    @Req() req: ActorRequest,
  ) {
    return this.employees.revokeAssignment(actor, businessId, employeeId, assignmentId, body, req.correlationId);
  }

  @Post(':businessId/employees/:employeeId/suspend')
  @ApiOkResponse()
  suspendEmployee(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Body() body: EmployeeActionReasonDto,
    @Req() req: ActorRequest,
  ) {
    return this.employees.updateEmployeeStatus(actor, businessId, employeeId, 'SUSPENDED', body, req.correlationId);
  }

  @Post(':businessId/employees/:employeeId/revoke')
  @ApiOkResponse()
  revokeEmployee(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Body() body: EmployeeActionReasonDto,
    @Req() req: ActorRequest,
  ) {
    return this.employees.updateEmployeeStatus(actor, businessId, employeeId, 'REVOKED', body, req.correlationId);
  }

  @Post(':businessId/employees/:employeeId/reactivate')
  @ApiOkResponse()
  reactivateEmployee(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Body() body: EmployeeActionReasonDto,
    @Req() req: ActorRequest,
  ) {
    return this.employees.updateEmployeeStatus(actor, businessId, employeeId, 'ACTIVE', body, req.correlationId);
  }

  @Patch(':businessId/employees/:employeeId/owner')
  @ApiOkResponse()
  setOwner(
    @CurrentUser() actor: Actor,
    @Param('businessId', ParseUUIDPipe) businessId: string,
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Body() body: SetOwnerFlagDto,
    @Req() req: ActorRequest,
  ) {
    return this.employees.setOwnerFlag(actor, businessId, employeeId, body, req.correlationId);
  }
}

@ApiTags('employee invitations')
@ApiBearerAuth()
@ApiResponse({status: 401, type: HttpErrorDto})
@ApiResponse({status: 403, type: HttpErrorDto})
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly employees: EmployeeService) {}

  @Get('me')
  @ApiOkResponse()
  listMine(@CurrentUser() actor: Actor) {
    return this.employees.listMyInvitations(actor);
  }

  @Post(':invitationId/accept')
  @ApiOkResponse()
  accept(
    @CurrentUser() actor: Actor,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @Body() body: RespondInvitationDto,
    @Req() req: ActorRequest,
  ) {
    return this.employees.respondInvitation(actor, invitationId, body.token, 'ACCEPT', req.correlationId);
  }

  @Post(':invitationId/decline')
  @ApiOkResponse()
  decline(
    @CurrentUser() actor: Actor,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @Body() body: RespondInvitationDto,
    @Req() req: ActorRequest,
  ) {
    return this.employees.respondInvitation(actor, invitationId, body.token, 'DECLINE', req.correlationId);
  }
}

@ApiTags('staff provider review')
@ApiBearerAuth()
@ApiResponse({status: 401, type: HttpErrorDto})
@ApiResponse({status: 403, type: HttpErrorDto})
@Controller('staff/business-verifications')
@UseGuards(RolesGuard)
@Roles('STAFF')
export class StaffBusinessVerificationController {
  constructor(private readonly businesses: BusinessService) {}

  @Get()
  @ApiOkResponse()
  list(@Query('status') status?: string) {
    return this.businesses.staffListVerifications(status);
  }

  @Get(':verificationId')
  @ApiOkResponse()
  detail(@Param('verificationId', ParseUUIDPipe) verificationId: string) {
    return this.businesses.staffGetVerificationDetail(verificationId);
  }

  @Post(':verificationId/review')
  @ApiOkResponse()
  startReview(
    @CurrentUser() actor: Actor,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Req() req: ActorRequest,
  ) {
    return this.businesses.staffStartReview(actor, verificationId, req.correlationId);
  }

  @Post(':verificationId/approve')
  @ApiOkResponse()
  approve(
    @CurrentUser() actor: Actor,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Body() body: OptionalReviewReasonDto,
    @Req() req: ActorRequest,
  ) {
    return this.businesses.staffDecide(actor, verificationId, 'APPROVED', body, req.correlationId);
  }

  @Post(':verificationId/reject')
  @ApiOkResponse()
  reject(
    @CurrentUser() actor: Actor,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Body() body: ReviewDecisionDto,
    @Req() req: ActorRequest,
  ) {
    return this.businesses.staffDecide(actor, verificationId, 'REJECTED', body, req.correlationId);
  }

  @Post(':verificationId/request-resubmission')
  @ApiOkResponse()
  requestResubmission(
    @CurrentUser() actor: Actor,
    @Param('verificationId', ParseUUIDPipe) verificationId: string,
    @Body() body: ReviewDecisionDto,
    @Req() req: ActorRequest,
  ) {
    return this.businesses.staffDecide(actor, verificationId, 'NEEDS_RESUBMISSION', body, req.correlationId);
  }
}
