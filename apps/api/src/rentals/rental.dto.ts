import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {Transform} from 'class-transformer';
import {IsArray, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, Max, Min} from 'class-validator';

export class CreateContractDto {
  @ApiProperty({format: 'uuid'}) @IsUUID() bookingId!: string;
}

export class ReviseContractDto {
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(8, 500) changeReason!: string;
}

export class ChecklistDto {
  @ApiProperty() @IsInt() @Min(0) odometerKm!: number;
  @ApiProperty() @IsInt() @Min(0) @Max(100) fuelOrBatteryPct!: number;
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(3, 250) location!: string;
  @ApiPropertyOptional() @IsOptional() @IsObject() checklist?: Record<string, unknown>;
  @ApiPropertyOptional({type: [String]}) @IsOptional() @IsArray() @IsString({each: true}) damages?: string[];
  @ApiPropertyOptional({type: [String]}) @IsOptional() @IsArray() @IsString({each: true}) accessories?: string[];
  @ApiPropertyOptional() @IsOptional() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(0, 500) notes?: string;
}

// Same lists as the CHECK constraints on the two evidence tables.
const handoverEvidenceKinds = ['OVERVIEW_PHOTO', 'KEY_AREA_PHOTO', 'EXISTING_DAMAGE_PHOTO', 'VIDEO', 'DOCUMENT', 'OTHER'] as const;
const returnEvidenceKinds = ['OVERVIEW_PHOTO', 'KEY_AREA_PHOTO', 'NEW_DAMAGE_PHOTO', 'VIDEO', 'DOCUMENT', 'OTHER'] as const;

class RentalEvidenceDto {
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(3, 120) label!: string;
}
export class HandoverEvidenceDto extends RentalEvidenceDto {
  @ApiProperty({enum: handoverEvidenceKinds}) @IsIn(handoverEvidenceKinds) kind!: typeof handoverEvidenceKinds[number];
}
export class ReturnEvidenceDto extends RentalEvidenceDto {
  @ApiProperty({enum: returnEvidenceKinds}) @IsIn(returnEvidenceKinds) kind!: typeof returnEvidenceKinds[number];
}

export class CustomerReturnConfirmDto {
  @ApiPropertyOptional() @IsOptional() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(0, 500) disagreementNote?: string;
}

export class ExceptionNoteDto {
  @ApiProperty() @Transform(({value}) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @Length(8, 500) reason!: string;
}
