import {ApiProperty, ApiPropertyOptional, PartialType, PickType} from '@nestjs/swagger';
import {Transform, Type} from 'class-transformer';
import {ArrayMaxSize, ArrayNotEmpty, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min} from 'class-validator';
import {trim} from '../providers/provider-common';
import {
  caseEvidenceKinds, claimStatuses, costKinds, decisionSources, incidentCategories, incidentStatuses, injuryStatuses, insuranceTypes,
  occurredPrecisions, operationalStates, recoveryKinds, responsibilityStatuses, severities, triState,
} from './incident-state';

const amount = /^[1-9]\d{0,17}$/;
const Text = (min: number, max: number): PropertyDecorator => (target, key) => {
  ApiProperty({minLength: min, maxLength: max})(target, key);
  Transform(trim)(target, key as string);
  IsString()(target, key as string);
  Length(min, max)(target, key as string);
};
const OptionalText = (min: number, max: number): PropertyDecorator => (target, key) => {
  ApiPropertyOptional({minLength: min, maxLength: max})(target, key);
  Transform(({value}) => (typeof value === 'string' ? value.trim() || undefined : value))(target, key as string);
  IsOptional()(target, key as string);
  IsString()(target, key as string);
  Length(min, max)(target, key as string);
};
const OneOf = (values: readonly string[]): PropertyDecorator => (target, key) => {
  ApiProperty({enum: values})(target, key);
  IsIn(values)(target, key as string);
};
const OptionalOneOf = (values: readonly string[]): PropertyDecorator => (target, key) => {
  ApiPropertyOptional({enum: values})(target, key);
  IsOptional()(target, key as string);
  IsIn(values)(target, key as string);
};
const Id = (): PropertyDecorator => (target, key) => {
  ApiProperty({format: 'uuid'})(target, key);
  IsUUID()(target, key as string);
};
const OptionalId = (): PropertyDecorator => (target, key) => {
  ApiPropertyOptional({format: 'uuid'})(target, key);
  IsOptional()(target, key as string);
  IsUUID()(target, key as string);
};
const OptionalAmount = (): PropertyDecorator => (target, key) => {
  ApiPropertyOptional({example: '1500000', description: 'Whole VND'})(target, key);
  IsOptional()(target, key as string);
  Matches(amount)(target, key as string);
};

export class VersionDto {
  @ApiProperty({minimum: 1}) @IsInt() @Min(1) version!: number;
}

class IncidentFactsDto {
  @ApiPropertyOptional({format: 'date-time'}) @IsOptional() @IsDateString({strict: true}) occurredAt?: string;
  @OptionalOneOf(occurredPrecisions) occurredPrecision?: string;
  @OptionalText(2, 300) location?: string;
  @OptionalOneOf(triState) vehicleDrivable?: string;
  @OptionalOneOf(injuryStatuses) injuryStatus?: string;
  @OptionalOneOf(triState) authorityContacted?: string;
  @OptionalOneOf(triState) insurerContacted?: string;
}

/** Only the vehicle or booking, a category and a rough severity are required, so an urgent report is never held up. */
export class CreateIncidentDto extends IncidentFactsDto {
  @Id() requestKey!: string;
  @OptionalId() bookingId?: string;
  @OptionalId() vehicleId?: string;
  @OneOf(incidentCategories) category!: string;
  @OneOf(severities) severity!: string;
  @OptionalText(3, 2000) description?: string;
}

export class SupplementIncidentDto extends IncidentFactsDto {
  @ApiProperty({minimum: 1}) @IsInt() @Min(1) version!: number;
  @OptionalText(3, 2000) note?: string;
}

export class IncidentQueryDto {
  @OptionalOneOf(incidentStatuses) status?: string;
  @OptionalOneOf(severities) severity?: string;
  @OptionalId() providerId?: string;
  @OptionalId() vehicleId?: string;
  @OptionalId() bookingId?: string;
  @ApiPropertyOptional({format: 'date-time'}) @IsOptional() @IsDateString({strict: true}) from?: string;
  @ApiPropertyOptional({format: 'date-time'}) @IsOptional() @IsDateString({strict: true}) to?: string;
  @OptionalOneOf(['1']) locked?: string;
  @OptionalId() before?: string;
  @ApiPropertyOptional({minimum: 1, maximum: 50}) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}

export class TriageDto extends VersionDto {
  @OneOf(incidentCategories) category!: string;
  @OneOf(severities) severity!: string;
  @Text(5, 500) reason!: string;
}
export class SeverityDto extends VersionDto {
  @OneOf(severities) severity!: string;
  @Text(5, 500) reason!: string;
}
export class IncidentStatusDto extends VersionDto {
  @OneOf(incidentStatuses) status!: string;
  @Text(5, 500) reason!: string;
}
export class AssignDto {
  @OneOf(['BONBON', 'PROVIDER']) scope!: 'BONBON' | 'PROVIDER';
  @OptionalId() assigneeId?: string;
  @Text(5, 500) reason!: string;
}
export class EvidenceRequestDto extends VersionDto {
  @OneOf(['CUSTOMER', 'PROVIDER']) party!: 'CUSTOMER' | 'PROVIDER';
  @Text(5, 500) message!: string;
}
export class CaseEvidenceDto {
  @OneOf(caseEvidenceKinds) kind!: string;
  @Text(3, 120) label!: string;
  @OptionalId() claimId?: string;
  @OptionalId() supersedesId?: string;
}
export class ResolutionDto extends VersionDto {
  @Text(5, 2000) summary!: string;
  @OneOf(decisionSources) decisionSource!: string;
  @Text(2, 200) decidedBy!: string;
  @ApiProperty({format: 'date-time'}) @IsDateString({strict: true}) decidedAt!: string;
  @Text(5, 1000) basis!: string;
  @Id() evidenceId!: string;
  @OneOf(responsibilityStatuses) responsibilityStatus!: string;
  @OptionalAmount() compensationAmount?: string;
}

export class SafetyFlagDto {
  @OneOf(operationalStates) operationalState!: string;
  @Text(5, 500) reason!: string;
}
export class ReleaseFlagDto {
  @Text(5, 500) reason!: string;
  @Id() evidenceId!: string;
}

export class CreatePolicyDto {
  @Text(2, 160) insurerName!: string;
  @ApiProperty() @Transform(trim) @Matches(/^[\p{L}\p{N}][\p{L}\p{N}/ ._-]{2,79}$/u) policyNumber!: string;
  @OneOf(insuranceTypes) insuranceType!: string;
  @Text(2, 160) insuredParty!: string;
  @ApiProperty({example: '2026-01-01'}) @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({strict: true}) effectiveDate!: string;
  @ApiProperty({example: '2027-01-01'}) @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({strict: true}) expirationDate!: string;
  @OptionalText(3, 2000) coverageSummary?: string;
}
export class EditPolicyDto extends PartialType(CreatePolicyDto) {
  @ApiProperty({minimum: 1}) @IsInt() @Min(1) version!: number;
}
export class ReviewPolicyDto extends VersionDto {
  @OneOf(['VERIFIED', 'REJECTED', 'REQUIRES_REVIEW']) status!: string;
  @Text(5, 500) note!: string;
}
export class PolicyEvidenceDto extends PickType(CaseEvidenceDto, ['label', 'supersedesId'] as const) {}

export class CreateClaimDto {
  @Id() requestKey!: string;
  @Id() policyId!: string;
  @OptionalAmount() claimedAmount?: string;
  @OptionalText(3, 1000) notes?: string;
}
export class EditClaimDto extends VersionDto {
  @OptionalAmount() claimedAmount?: string;
  @OptionalText(3, 1000) notes?: string;
}
export class ClaimStatusDto extends VersionDto {
  @OneOf(claimStatuses) status!: string;
  @Text(5, 500) reason!: string;
  @OptionalText(2, 120) insurerReference?: string;
  @OptionalAmount() confirmedAmount?: string;
  @OptionalAmount() receivedAmount?: string;
  @OptionalId() evidenceId?: string;
}

export class CostRecordDto {
  @OneOf([...costKinds, ...recoveryKinds]) kind!: string;
  @ApiProperty({example: '1500000'}) @Matches(amount) amount!: string;
  @Text(5, 500) description!: string;
  @Id() evidenceId!: string;
  @OptionalId() ledgerTransactionId?: string;
  @OptionalId() supersedesId?: string;
}
export class IncidentDeductionDto {
  @ApiProperty({example: '500000'}) @Matches(amount) proposedAmount!: string;
  @Text(5, 500) reason!: string;
  @ApiProperty({type: [String], format: 'uuid'}) @ArrayNotEmpty() @ArrayMaxSize(5) @IsUUID(undefined, {each: true}) evidenceIds!: string[];
}
export class StatusFilterDto {
  @OptionalText(3, 40) status?: string;
}
