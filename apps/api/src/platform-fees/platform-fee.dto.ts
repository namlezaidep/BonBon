import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {Transform} from 'class-transformer';
import {IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min} from 'class-validator';

export class CreateFeePolicyDto {
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString() @Length(3, 60) code!: string;

  @ApiProperty({description: 'Basis points (100 bps = 1.00%)'})
  @IsInt() @Min(0) @Max(10000) feeRateBps!: number;

  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(10, 500) description!: string;

  @ApiPropertyOptional({format: 'date-time'}) @IsOptional() @IsString() effectiveFrom?: string;
  @ApiPropertyOptional({format: 'date-time'}) @IsOptional() @IsString() effectiveTo?: string;
}

export class RecognizeFeeDto {
  @ApiProperty({format: 'uuid'}) @IsUUID() bookingId!: string;
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(3, 120) completionEventRef!: string;
}

export class AdjustFeeDto {
  @ApiProperty({format: 'uuid'}) @IsUUID() refundId!: string;
  @ApiProperty() @Matches(/^[1-9]\d{0,18}$/) refundedRentalAmount!: string;
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(5, 500) reason!: string;
}
