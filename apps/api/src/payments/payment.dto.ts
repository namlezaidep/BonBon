import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {Transform} from 'class-transformer';
import {IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min} from 'class-validator';
import {paymentGateways, paymentStatuses} from './payment-state';

export class CheckoutBookingDto {
  @ApiPropertyOptional({format: 'uuid'})
  @IsOptional()
  @IsUUID()
  idempotencyKey?: string;

  @ApiPropertyOptional({enum: paymentGateways})
  @IsOptional()
  @IsIn(paymentGateways)
  gateway?: typeof paymentGateways[number];

  @ApiPropertyOptional({enum: ['vn', 'en'], default: 'vn'})
  @IsOptional()
  @IsIn(['vn', 'en'])
  locale?: 'vn' | 'en';
}

export class PaymentListQueryDto {
  @ApiPropertyOptional({enum: paymentStatuses})
  @IsOptional()
  @IsIn(paymentStatuses)
  status?: typeof paymentStatuses[number];

  @ApiPropertyOptional({enum: paymentGateways})
  @IsOptional()
  @IsIn(paymentGateways)
  gateway?: typeof paymentGateways[number];

  @ApiPropertyOptional({format: 'uuid'})
  @IsOptional()
  @IsUUID()
  before?: string;

  @ApiPropertyOptional({minimum: 1, maximum: 50, default: 20})
  @Transform(({value}) => (typeof value === 'string' && /^\d{1,2}$/.test(value) ? Number(value) : value))
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class ExceptionListQueryDto {
  @ApiPropertyOptional({enum: ['OPEN', 'INVESTIGATING', 'RESOLVED', 'REFUND_REQUIRED']})
  @IsOptional()
  @IsIn(['OPEN', 'INVESTIGATING', 'RESOLVED', 'REFUND_REQUIRED'])
  status?: 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'REFUND_REQUIRED';

  @ApiPropertyOptional({minimum: 1, maximum: 50, default: 20})
  @Transform(({value}) => (typeof value === 'string' && /^\d{1,2}$/.test(value) ? Number(value) : value))
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class ResolveReconciliationDto {
  @ApiProperty({
    enum: [
      'MARK_FAILED',
      'MARK_REFUND_REQUIRED',
      'KEEP_INVESTIGATING',
      'CONFIRM_WITH_VERIFIED_PROOF',
      'RESOLVE_EXCEPTION',
    ],
  })
  @IsIn([
    'MARK_FAILED',
    'MARK_REFUND_REQUIRED',
    'KEEP_INVESTIGATING',
    'CONFIRM_WITH_VERIFIED_PROOF',
    'RESOLVE_EXCEPTION',
  ])
  resolution!:
    | 'MARK_FAILED'
    | 'MARK_REFUND_REQUIRED'
    | 'KEEP_INVESTIGATING'
    | 'CONFIRM_WITH_VERIFIED_PROOF'
    | 'RESOLVE_EXCEPTION';

  @ApiProperty()
  @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(8, 500)
  reason!: string;

  @ApiProperty()
  @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(3, 120)
  evidenceRef!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 120)
  gatewayTransactionId?: string;

  @ApiPropertyOptional({format: 'uuid'})
  @IsOptional()
  @IsUUID()
  exceptionId?: string;
}

export class SimulateMockPaymentDto {
  @ApiProperty({
    enum: ['SUCCEED', 'FAIL', 'PARTIAL_RENT_ONLY', 'PARTIAL_DEPOSIT_ONLY', 'TIMEOUT'],
  })
  @IsIn(['SUCCEED', 'FAIL', 'PARTIAL_RENT_ONLY', 'PARTIAL_DEPOSIT_ONLY', 'TIMEOUT'])
  scenario!: 'SUCCEED' | 'FAIL' | 'PARTIAL_RENT_ONLY' | 'PARTIAL_DEPOSIT_ONLY' | 'TIMEOUT';
}
