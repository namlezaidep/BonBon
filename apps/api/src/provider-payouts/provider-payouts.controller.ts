import {Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Post, Put, Query, Req} from '@nestjs/common';
import {ApiBearerAuth, ApiTags} from '@nestjs/swagger';
import {CurrentUser} from '../auth/access.decorators';
import type {Actor, ActorRequest} from '../auth/access.guard';
import {FinanceLedgerService} from '../finance/finance-ledger.service';
import {RolesService} from '../roles/roles.module';
import {
  ExecutePayoutDto,
  ImportReconciliationDto,
  PayoutListQueryDto,
  PreparePayoutDto,
  ReconcilePayoutDto,
  UpsertBankAccountDto,
  VerifyBankAccountDto,
} from './payout.dto';
import {ProviderPayoutsService} from './provider-payouts.service';

@ApiTags('Provider Payouts & Finance')
@ApiBearerAuth()
@Controller()
export class ProviderPayoutsController {
  constructor(
    private readonly payouts: ProviderPayoutsService,
    private readonly ledger: FinanceLedgerService,
    private readonly roles: RolesService,
  ) {}

  private async requireInternalRead(actor: Actor) {
    const roles = await this.roles.globalRoles(actor.accountId);
    const isIc = await this.roles.isInternalControl(actor.accountId);
    if (!isIc && !roles.includes('FINANCE') && !roles.includes('ADMIN') && !roles.includes('STAFF')) {
      throw new ForbiddenException();
    }
  }

  private async requireFinanceOnly(actor: Actor) {
    const isIc = await this.roles.isInternalControl(actor.accountId);
    const roles = await this.roles.globalRoles(actor.accountId);
    if (isIc || !roles.includes('FINANCE')) throw new ForbiddenException();
  }

  // --- Provider ---
  @Get('provider/finance')
  providerSummary(@CurrentUser() actor: Actor) {
    return this.payouts.providerFinanceSummary(actor);
  }

  @Get('provider/bank-accounts')
  listMyBanks(@CurrentUser() actor: Actor, @Query('providerId', new ParseUUIDPipe({optional: true})) providerId?: string) {
    return this.payouts.listProviderBankAccounts(actor, providerId);
  }

  @Post('provider/bank-accounts')
  addBank(@CurrentUser() actor: Actor, @Body() body: UpsertBankAccountDto, @Req() req: ActorRequest) {
    return this.payouts.addBankAccount(actor, body, req.correlationId);
  }

  @Put('provider/bank-accounts/:id')
  updateBank(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpsertBankAccountDto,
    @Req() req: ActorRequest,
  ) {
    return this.payouts.updateBankAccount(actor, id, body, req.correlationId);
  }

  // --- Finance ---
  @Get('finance/bank-accounts')
  financeBanks(@CurrentUser() actor: Actor) {
    return this.payouts.listAllBankAccountsForFinance(actor);
  }

  @Post('finance/bank-accounts/:id/verify')
  verifyBank(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VerifyBankAccountDto,
    @Req() req: ActorRequest,
  ) {
    return this.payouts.verifyBankAccount(actor, id, body, req.correlationId);
  }

  @Get('finance/provider-payouts')
  listPayouts(@CurrentUser() actor: Actor, @Query() query: PayoutListQueryDto) {
    return this.payouts.listFinancePayouts(actor, query);
  }

  @Get('finance/provider-payouts/:id')
  payoutDetail(@CurrentUser() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.getPayoutDetail(actor, id);
  }

  @Post('finance/provider-payouts/prepare')
  prepare(@CurrentUser() actor: Actor, @Body() body: PreparePayoutDto, @Req() req: ActorRequest) {
    return this.payouts.preparePayout(actor, body, req.correlationId);
  }

  @Post('finance/provider-payouts/:id/execute')
  execute(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ExecutePayoutDto,
    @Req() req: ActorRequest,
  ) {
    return this.payouts.executePayout(actor, id, body, req.correlationId, false);
  }

  @Post('finance/provider-payouts/:id/retry')
  retry(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ExecutePayoutDto,
    @Req() req: ActorRequest,
  ) {
    return this.payouts.executePayout(actor, id, body, req.correlationId, true);
  }

  @Post('finance/provider-payouts/:id/reconcile')
  reconcile(
    @CurrentUser() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReconcilePayoutDto,
    @Req() req: ActorRequest,
  ) {
    return this.payouts.reconcilePayout(actor, id, body, req.correlationId);
  }

  @Get('finance/ledger')
  async getLedger(@CurrentUser() actor: Actor, @Query('bookingId', new ParseUUIDPipe({optional: true})) bookingId?: string) {
    await this.requireInternalRead(actor);
    return this.ledger.listTransactions(bookingId);
  }

  @Get('finance/reconciliation')
  async getReconciliation(@CurrentUser() actor: Actor) {
    await this.requireInternalRead(actor);
    return this.ledger.listReconciliations();
  }

  @Post('finance/reconciliation/import')
  async importRecon(@CurrentUser() actor: Actor, @Body() body: ImportReconciliationDto) {
    await this.requireFinanceOnly(actor);
    return this.ledger.importReconciliationBatch(actor.accountId, body);
  }

  @Get('admin/financial-overview')
  overview(@CurrentUser() actor: Actor) {
    return this.payouts.financialOverview(actor);
  }
}
