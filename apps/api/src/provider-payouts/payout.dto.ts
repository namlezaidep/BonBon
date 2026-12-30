import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {Transform, Type} from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  ValidateNested,
} from 'class-validator';
import {payoutStatuses} from './payout-state';

export class UpsertBankAccountDto {
  @ApiProperty({format: 'uuid'}) @IsUUID() providerId!: string;
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(2, 100) bankName!: string;
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString() @Length(2, 20) bankCode!: string;
  @ApiProperty() @Matches(/^[0-9]{6,24}$/) accountNumber!: string;
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString() @Length(3, 120) accountHolder!: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPrimary?: boolean;
}

export class VerifyBankAccountDto {
  @ApiProperty({enum: ['VERIFY', 'REJECT', 'SUSPEND']})
  @IsIn(['VERIFY', 'REJECT', 'SUSPEND'])
  decision!: 'VERIFY' | 'REJECT' | 'SUSPEND';

  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(5, 300) note!: string;
}

export class PreparePayoutDto {
  @ApiProperty({format: 'uuid'}) @IsUUID() bookingId!: string;
  @ApiPropertyOptional({format: 'uuid'}) @IsOptional() @IsUUID() idempotencyKey?: string;
}

export class ExecutePayoutDto {
  @ApiPropertyOptional({enum: ['SUCCEED', 'FAIL', 'TIMEOUT'], default: 'SUCCEED'})
  @IsOptional() @IsIn(['SUCCEED', 'FAIL', 'TIMEOUT']) scenario?: 'SUCCEED' | 'FAIL' | 'TIMEOUT';

  @ApiPropertyOptional({example: '3300'})
  @IsOptional() @Matches(/^\d{1,12}$/) bankTransferFeeVnd?: string;

  @ApiPropertyOptional() @IsOptional() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(5, 500) manualReason?: string;

  @ApiPropertyOptional() @IsOptional() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(3, 120) evidenceRef?: string;
}

export class ReconcilePayoutDto {
  @ApiProperty({enum: ['MARK_SUCCEEDED', 'MARK_FAILED', 'MANUAL_REVIEW']})
  @IsIn(['MARK_SUCCEEDED', 'MARK_FAILED', 'MANUAL_REVIEW'])
  resolution!: 'MARK_SUCCEEDED' | 'MARK_FAILED' | 'MANUAL_REVIEW';

  @ApiPropertyOptional() @IsOptional() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(3, 120) externalReference?: string;

  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(8, 500) reason!: string;

  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(3, 120) evidenceRef!: string;
}

export class PayoutListQueryDto {
  @ApiPropertyOptional({enum: payoutStatuses}) @IsOptional() @IsIn(payoutStatuses) status?: typeof payoutStatuses[number];
}

export class ReconItemInputDto {
  @ApiProperty() @IsString() @Length(3, 60) referenceCode!: string;
  @ApiProperty() @Matches(/^\d{1,19}$/) externalAmount!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 120) evidenceRef?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 300) note?: string;
}

export class ImportReconciliationDto {
  @ApiProperty({enum: ['PAYMENT', 'REFUND', 'PLATFORM_FEE', 'PAYOUT', 'BANK_TRANSFER']})
  @IsIn(['PAYMENT', 'REFUND', 'PLATFORM_FEE', 'PAYOUT', 'BANK_TRANSFER'])
  kind!: 'PAYMENT' | 'REFUND' | 'PLATFORM_FEE' | 'PAYOUT' | 'BANK_TRANSFER';

  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 300) notes?: string;

  @ApiProperty({type: [ReconItemInputDto]})
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100)
  @ValidateNested({each: true}) @Type(() => ReconItemInputDto)
  items!: ReconItemInputDto[];
}
