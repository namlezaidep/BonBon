import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {IsDateString, IsIn, IsInt, IsOptional, IsString, Length, Min} from 'class-validator';
import {policyCategories, type PolicyCategory} from './policy-rules';

export class PolicyVersionDto {
  @ApiProperty() @IsInt() @Min(1) version!: number;
}

export class PolicyDraftDto {
  @ApiProperty({enum:policyCategories}) @IsIn(policyCategories) category!: PolicyCategory;
  @ApiProperty() @IsString() @Length(3,1800) content!: string;
}

export class EditPolicyDto extends PolicyVersionDto {
  @ApiProperty() @IsString() @Length(3,1800) content!: string;
}

export class ReviewPolicyDto extends PolicyVersionDto {
  @ApiProperty({enum:['APPROVE','REJECT']}) @IsIn(['APPROVE','REJECT']) action!: 'APPROVE' | 'REJECT';
  @ApiProperty() @IsString() @Length(3,350) reason!: string;
  @ApiPropertyOptional({format:'date-time'})
  @IsOptional() @IsDateString({strict:true,strictSeparator:true}) expiresAt?: string;
}
