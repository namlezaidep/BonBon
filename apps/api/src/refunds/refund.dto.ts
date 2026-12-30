import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {Transform} from 'class-transformer';
import {IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min} from 'class-validator';
import {refundStatuses, refundTypes} from './refund-state';

export class CreateRefundDto {
  @ApiProperty({format: 'uuid'}) @IsUUID() paymentId!: string;
  @ApiPropertyOptional({format: 'uuid'}) @IsOptional() @IsUUID() idempotencyKey?: string;
  @ApiPropertyOptional({format: 'uuid'}) @IsOptional() @IsUUID() paymentAllocationId?: string;
  @ApiPropertyOptional({format: 'uuid'}) @IsOptional() @IsUUID() paymentExceptionId?: string;
  @ApiPropertyOptional({format: 'uuid'}) @IsOptional() @IsUUID() policyVersionId?: string;
  @ApiProperty({enum: refundTypes}) @IsIn(refundTypes) refundType!: typeof refundTypes[number];
  @ApiProperty({example: '500000'}) @Matches(/^[1-9]\d{0,18}$/) amount!: string;
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(5, 500) reason!: string;
}

export class ReviewRefundDto {
  @ApiProperty({enum: ['APPROVE', 'REJECT', 'CANCEL']})
  @IsIn(['APPROVE', 'REJECT', 'CANCEL'])
  action!: 'APPROVE' | 'REJECT' | 'CANCEL';

  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(5, 500) note!: string;
}

export class ExecuteRefundDto {
  @ApiPropertyOptional({enum: ['SUCCEED', 'FAIL', 'TIMEOUT'], default: 'SUCCEED'})
  @IsOptional()
  @IsIn(['SUCCEED', 'FAIL', 'TIMEOUT'])
  scenario?: 'SUCCEED' | 'FAIL' | 'TIMEOUT';
}

export class ReconcileRefundDto {
  @ApiProperty({enum: ['MARK_SUCCEEDED', 'MARK_FAILED']})
  @IsIn(['MARK_SUCCEEDED', 'MARK_FAILED'])
  resolution!: 'MARK_SUCCEEDED' | 'MARK_FAILED';

  @ApiPropertyOptional() @IsOptional() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(3, 120) gatewayReference?: string;

  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(8, 500) reason!: string;
}

export class RefundListQueryDto {
  @ApiPropertyOptional({enum: refundStatuses}) @IsOptional() @IsIn(refundStatuses) status?: typeof refundStatuses[number];
  @ApiPropertyOptional({enum: refundTypes}) @IsOptional() @IsIn(refundTypes) refundType?: typeof refundTypes[number];
  @ApiPropertyOptional({minimum: 1, maximum: 50, default: 20})
  @Transform(({value}) => (typeof value === 'string' && /^\d{1,2}$/.test(value) ? Number(value) : value))
  @IsOptional() @IsInt() @Min(1) @Max(50) limit?: number;
}

export class CreateRefundPolicyDraftDto {
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString() @Length(3, 60) code!: string;
  @ApiProperty({enum: refundTypes}) @IsIn(refundTypes) refundType!: typeof refundTypes[number];
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(10, 500) description!: string;
}
