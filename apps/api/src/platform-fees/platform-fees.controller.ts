import {Body, Controller, Get, Param, ParseUUIDPipe, Post, Req} from '@nestjs/common';
import {ApiBearerAuth, ApiTags} from '@nestjs/swagger';
import {CurrentUser} from '../auth/access.decorators';
import type {Actor, ActorRequest} from '../auth/access.guard';
import {AdjustFeeDto, CreateFeePolicyDto, RecognizeFeeDto} from './platform-fee.dto';
import {PlatformFeesService} from './platform-fees.service';

@ApiTags('Platform Fees')
@ApiBearerAuth()
@Controller()
export class PlatformFeesController {
  constructor(private readonly service: PlatformFeesService) {}

  @Get('finance/platform-fees')
  listSnapshots(@CurrentUser() actor: Actor) {
    return this.service.listSnapshots(actor);
  }

  @Get('admin/platform-fee-policies')
  listPolicies(@CurrentUser() actor: Actor) {
    return this.service.listPolicies(actor);
  }

  @Post('admin/platform-fee-policies')
  createPolicy(@CurrentUser() actor: Actor, @Body() body: CreateFeePolicyDto, @Req() req: ActorRequest) {
    return this.service.createPolicyDraft(actor, body, req.correlationId);
  }

  @Post('admin/platform-fee-policies/:id/activate')
  activatePolicy(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: ActorRequest,
  ) {
    return this.service.approveAndActivatePolicy(actor, id, req.correlationId);
  }

  @Post('finance/platform-fees/recognize')
  recognize(@CurrentUser() actor: Actor, @Body() body: RecognizeFeeDto, @Req() req: ActorRequest) {
    return this.service.recognizeByFinance(actor, body, req.correlationId);
  }

  @Post('finance/platform-fees/:snapshotId/adjust')
  adjust(
    @CurrentUser() actor: Actor,
    @Param('snapshotId', ParseUUIDPipe) snapshotId: string,
    @Body() body: AdjustFeeDto,
    @Req() req: ActorRequest,
  ) {
    return this.service.createAdjustmentForRefund(actor, snapshotId, body, req.correlationId);
  }
}
