import {BadRequestException, Body, Controller, HttpCode, Inject, Injectable, Module, Post, UnprocessableEntityException} from '@nestjs/common';
import {ApiProperty, ApiTags} from '@nestjs/swagger';
import {IsUUID, Matches} from 'class-validator';
import type {Prisma} from '@prisma/client';
import {Public} from '../auth/access.decorators';
import {PrismaService} from '../database/prisma.module';
import {RentalPoliciesModule} from '../rental-policies/rental-policies.module';
import {RentalPoliciesService} from '../rental-policies/rental-policies.service';
import {rentalWindow} from '../search/availability';
import {SearchModule} from '../search/search.module';
import {SearchService} from '../search/search.service';
import {DEPOSIT_POLICY, UnapprovedDepositPolicy, type DepositPolicy} from './deposit-policy';
import {rentalSubtotal} from './quote-money';

class QuoteDto {
  @ApiProperty({format:'uuid'}) @IsUUID() vehicleId!: string;
  @ApiProperty({format:'date'}) @Matches(/^[1-9]\d{3}-\d{2}-\d{2}$/) startDate!: string;
  @ApiProperty({format:'date'}) @Matches(/^[1-9]\d{3}-\d{2}-\d{2}$/) endDate!: string;
}

@Injectable()
export class PricingSnapshotService {
  constructor(
    private readonly db: PrismaService,
    private readonly search: SearchService,
    private readonly policies: RentalPoliciesService,
    @Inject(DEPOSIT_POLICY) private readonly deposits: DepositPolicy,
  ) {}

  // Future Booking callers own the transaction, isolation and inventory lock.
  async capture(tx: Prisma.TransactionClient, body: QuoteDto) {
    let window: ReturnType<typeof rentalWindow>;
    try {
      window=rentalWindow(body.startDate,body.endDate);
      rentalSubtotal('1',window);
    } catch {
      throw new BadRequestException('Invalid rental period');
    }
    const source=await this.search.priceSource(body.vehicleId,tx);
    let money: ReturnType<typeof rentalSubtotal>;
    try {
      money=rentalSubtotal(source.dailyPrice,window);
    } catch {
      throw new UnprocessableEntityException('Subtotal exceeds storage precision');
    }
    const policies=await this.policies.applicable(tx,body.vehicleId,source.providerId,source.at);
    const deposit=await this.deposits.resolve(tx,{vehicleId:body.vehicleId,policies});
    return {
      vehicleId:body.vehicleId,providerId:source.providerId,businessId:source.businessId,
      dailyPrice:source.dailyPrice,priceVersion:source.priceVersion,priceVersionId:source.priceVersionId,
      priceEffectiveAt:source.effectiveAt,quoteCreatedAt:source.at,startDate:body.startDate,endDate:body.endDate,
      pickupLocation:source.pickupLocation,vehicleLabel:source.vehicleLabel,
      ...money,policies,deposit,
    };
  }

  async quote(body: QuoteDto) {
    const {providerId: _provider, businessId: _business, deposit: _deposit, ...quote}=await this.db.$transaction(
      tx=>this.capture(tx,body),{isolationLevel:'RepeatableRead'},
    );
    return quote;
  }
}

@ApiTags('Pricing')
@Controller('pricing')
class PricingController {
  constructor(private readonly pricing: PricingSnapshotService) {}

  @Public()
  @Post('quote')
  @HttpCode(200)
  quote(@Body() body: QuoteDto) {
    return this.pricing.quote(body);
  }
}

@Module({
  imports:[SearchModule,RentalPoliciesModule],
  providers:[PricingSnapshotService,{provide:DEPOSIT_POLICY,useClass:UnapprovedDepositPolicy}],
  controllers:[PricingController],
  exports:[PricingSnapshotService],
})
export class PricingModule {}
