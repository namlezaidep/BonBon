import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {Transform} from 'class-transformer';
import {IsIn, IsOptional, IsString, IsUUID, Length, Matches} from 'class-validator';
import {evidenceKinds} from './deduction-dispute-state';

export class CreateDeductionDto {
  @ApiProperty({format: 'uuid'}) @IsUUID() bookingId!: string;
  @ApiProperty({example: '500000'}) @Matches(/^[1-9]\d{0,18}$/) proposedAmount!: string;
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(5, 500) reason!: string;
}

export class UploadEvidenceDto {
  @ApiProperty({enum: evidenceKinds}) @IsIn(evidenceKinds) kind!: typeof evidenceKinds[number];
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(3, 120) label!: string;
  @ApiPropertyOptional({format: 'uuid'}) @IsOptional() @IsUUID() disputeId?: string;
}

export class ReviewDeductionDto {
  @ApiProperty({enum: ['APPROVE', 'PARTIALLY_APPROVE', 'REJECT']})
  @IsIn(['APPROVE', 'PARTIALLY_APPROVE', 'REJECT'])
  decision!: 'APPROVE' | 'PARTIALLY_APPROVE' | 'REJECT';

  @ApiPropertyOptional({example: '300000'})
  @IsOptional()
  @Matches(/^\d{1,19}$/)
  approvedAmount?: string;

  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(5, 500) reviewNote!: string;
}

export class OpenDisputeDto {
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(10, 1000) reason!: string;
}

export class ResolveDisputeDto {
  @ApiProperty({example: '200000'}) @Matches(/^\d{1,19}$/) resolutionAmount!: string;
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(8, 500) resolutionNote!: string;
}

export class InternalControlNoteDto {
  @ApiProperty({enum: ['DELAY_CAUSE', 'EXPLANATION_REQUEST', 'RECOMMENDATION']})
  @IsIn(['DELAY_CAUSE', 'EXPLANATION_REQUEST', 'RECOMMENDATION'])
  noteType!: 'DELAY_CAUSE' | 'EXPLANATION_REQUEST' | 'RECOMMENDATION';

  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(8, 500) content!: string;
}

export class RecordPhoneAttemptDto {
  @ApiProperty({enum: ['REACHED', 'NO_ANSWER', 'FAILED']})
  @IsIn(['REACHED', 'NO_ANSWER', 'FAILED'])
  outcome!: 'REACHED' | 'NO_ANSWER' | 'FAILED';

  @ApiPropertyOptional() @IsOptional() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(2, 300) note?: string;
}
