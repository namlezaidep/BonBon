import {Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put, Req, UploadedFile} from '@nestjs/common';
import {ApiBearerAuth, ApiTags} from '@nestjs/swagger';
import {CurrentUser} from '../auth/access.decorators';
import type {Actor, ActorRequest} from '../auth/access.guard';
import {
  ChecklistDto,
  CreateContractDto,
  CustomerReturnConfirmDto,
  HandoverEvidenceDto,
  ReturnEvidenceDto,
  ReviseContractDto,
} from './rental.dto';
import {EvidenceUpload} from '../incidents/evidence-storage';
import type {UploadedVehicleFile} from '../vehicles/vehicle-file';
import {RentalsService} from './rentals.service';

@ApiTags('Contracts, Handover, Return & Completion')
@ApiBearerAuth()
@Controller()
export class RentalsController {
  constructor(private readonly rentals: RentalsService) {}

  @Get('bookings/:bookingId/lifecycle')
  lifecycle(@CurrentUser() actor: Actor, @Param('bookingId', ParseUUIDPipe) bookingId: string) {
    return this.rentals.getBookingLifecycle(actor, bookingId);
  }

  @Get('provider/operations')
  providerQueue(@CurrentUser() actor: Actor) {
    return this.rentals.listOperationalQueue(actor, 'provider');
  }

  @Get('staff/operations')
  staffQueue(@CurrentUser() actor: Actor) {
    return this.rentals.listOperationalQueue(actor, 'staff');
  }

  // --- Contract ---
  @Post('contracts')
  createContract(@CurrentUser() actor: Actor, @Body() body: CreateContractDto, @Req() req: ActorRequest) {
    return this.rentals.createContract(actor, body.bookingId, req.correlationId);
  }

  @Post('contracts/:id/revise')
  reviseContract(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReviseContractDto,
    @Req() req: ActorRequest,
  ) {
    return this.rentals.reviseContract(actor, id, body, req.correlationId);
  }

  @Post('contracts/:id/accept')
  acceptContract(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: ActorRequest,
  ) {
    return this.rentals.acceptContract(actor, id, {ipAddress: req.ip, userAgent}, req.correlationId);
  }

  // --- Handover ---
  @Put('bookings/:bookingId/handover')
  upsertHandover(
    @CurrentUser() actor: Actor,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Body() body: ChecklistDto,
    @Req() req: ActorRequest,
  ) {
    return this.rentals.upsertHandover(actor, bookingId, body, req.correlationId);
  }

  @Post('handovers/:id/evidence')
  @EvidenceUpload()
  handoverEvidence(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: HandoverEvidenceDto,
    @UploadedFile() file: UploadedVehicleFile | undefined,
    @Req() req: ActorRequest,
  ) {
    return this.rentals.uploadHandoverEvidence(actor, id, body, file, req.correlationId);
  }

  @Post('handovers/:id/provider-confirm')
  providerConfirmHandover(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: ActorRequest,
  ) {
    return this.rentals.providerConfirmHandover(actor, id, req.correlationId);
  }

  @Post('handovers/:id/customer-confirm')
  customerConfirmHandover(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: ActorRequest,
  ) {
    return this.rentals.customerConfirmHandover(actor, id, req.correlationId);
  }

  // --- Return ---
  @Put('bookings/:bookingId/return')
  upsertReturn(
    @CurrentUser() actor: Actor,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Body() body: ChecklistDto,
    @Req() req: ActorRequest,
  ) {
    return this.rentals.upsertReturn(actor, bookingId, body, req.correlationId);
  }

  @Post('returns/:id/evidence')
  @EvidenceUpload()
  returnEvidence(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReturnEvidenceDto,
    @UploadedFile() file: UploadedVehicleFile | undefined,
    @Req() req: ActorRequest,
  ) {
    return this.rentals.uploadReturnEvidence(actor, id, body, file, req.correlationId);
  }

  @Post('returns/:id/provider-confirm')
  providerConfirmReturn(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: ActorRequest,
  ) {
    return this.rentals.providerConfirmReturn(actor, id, req.correlationId);
  }

  @Post('returns/:id/customer-confirm')
  customerConfirmReturn(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CustomerReturnConfirmDto,
    @Req() req: ActorRequest,
  ) {
    return this.rentals.customerConfirmReturn(actor, id, body, req.correlationId);
  }

  // --- Completion & Finance Outbox ---
  @Get('bookings/:bookingId/completion-check')
  checkCompletion(@CurrentUser() actor: Actor, @Param('bookingId', ParseUUIDPipe) bookingId: string) {
    return this.rentals.checkCompletionEligibilityForActor(actor, bookingId);
  }

  @Post('bookings/:bookingId/complete')
  complete(
    @CurrentUser() actor: Actor,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Req() req: ActorRequest,
  ) {
    return this.rentals.completeRental(actor, bookingId, req.correlationId);
  }

  @Post('bookings/:bookingId/completion-sync')
  syncOutbox(
    @CurrentUser() actor: Actor,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Req() req: ActorRequest,
  ) {
    return this.rentals.syncCompletionOutbox(actor, bookingId, req.correlationId);
  }
}
