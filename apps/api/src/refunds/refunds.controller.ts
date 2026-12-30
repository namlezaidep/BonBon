import {Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req} from '@nestjs/common';
import {ApiBearerAuth, ApiTags} from '@nestjs/swagger';
import {CurrentUser} from '../auth/access.decorators';
import type {Actor, ActorRequest} from '../auth/access.guard';
import {
  CreateRefundDto,
  CreateRefundPolicyDraftDto,
  ExecuteRefundDto,
  ReconcileRefundDto,
  RefundListQueryDto,
  ReviewRefundDto,
} from './refund.dto';
import {RefundsService} from './refunds.service';

@ApiTags('Refunds')
@ApiBearerAuth()
@Controller()
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Get('refunds/my')
  my(@CurrentUser() actor: Actor) {
    return this.refunds.listForCustomer(actor);
  }

  @Get('refunds/:id')
  myDetail(@CurrentUser() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.refunds.detailForCustomer(actor, id);
  }

  @Get('staff/refunds')
  staffList(@CurrentUser() actor: Actor, @Query() query: RefundListQueryDto) {
    return this.refunds.listForStaff(actor, query);
  }

  @Get('staff/refunds/:id')
  staffDetail(@CurrentUser() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.refunds.detailForStaff(actor, id);
  }

  @Get('finance/refunds/reconciliation')
  reconciliation(@CurrentUser() actor: Actor) {
    return this.refunds.reconciliationOverview(actor);
  }

  @Post('finance/refunds')
  create(@CurrentUser() actor: Actor, @Body() body: CreateRefundDto, @Req() req: ActorRequest) {
    return this.refunds.createRefundRequest(actor, body, req.correlationId);
  }

  @Post('finance/refunds/:id/review')
  review(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReviewRefundDto,
    @Req() req: ActorRequest,
  ) {
    return this.refunds.reviewRefund(actor, id, body, req.correlationId);
  }

  @Post('finance/refunds/:id/execute')
  execute(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ExecuteRefundDto,
    @Req() req: ActorRequest,
  ) {
    return this.refunds.executeRefund(actor, id, body, req.correlationId);
  }

  @Post('finance/refunds/:id/reconcile')
  reconcile(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReconcileRefundDto,
    @Req() req: ActorRequest,
  ) {
    return this.refunds.reconcileRefund(actor, id, body, req.correlationId);
  }

  @Get('staff/refund-policies')
  listPolicies(@CurrentUser() actor: Actor) {
    return this.refunds.listPolicies(actor);
  }

  @Post('finance/refund-policies')
  createPolicy(@CurrentUser() actor: Actor, @Body() body: CreateRefundPolicyDraftDto) {
    return this.refunds.createPolicyDraft(actor, body);
  }
}
