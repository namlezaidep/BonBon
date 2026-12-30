import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsEmpty, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min} from 'class-validator';
import {OWNERSHIP_DOCUMENT_KINDS, OWNERSHIP_RELATION_TYPES} from '@bonbon/shared';
import {reviewActions} from './vehicle-policy';

export class VehicleDetailsDto {
  @ApiProperty() @IsString() @Length(1,60) brand!:string;
  @ApiProperty() @IsString() @Length(1,60) model!:string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1,60) trimName?:string;
  @ApiProperty() @IsInt() @Min(1886) @Max(new Date().getUTCFullYear()+1) year!:number;
  @ApiProperty() @IsString() @Length(1,50) color!:string;
  @ApiProperty() @IsInt() @Min(1) @Max(100) seats!:number;
  @ApiProperty() @IsString() @Length(1,60) category!:string;
  @ApiProperty() @IsString() @Length(1,60) fuel!:string;
  @ApiProperty() @IsString() @Length(1,60) transmission!:string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1,100) engineSpec?:string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1,100) fuelConsumption?:string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1,60) drivetrain?:string;
  @ApiPropertyOptional({type:[String]}) @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({each:true}) @Length(1,100,{each:true}) features?:string[];
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1,1800) condition?:string;
  @ApiProperty() @IsString() @Length(1,200) pickupLocation!:string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1,1000) handoverRules?:string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1,1000) usageLimits?:string;
  @ApiProperty() @IsString() @Length(5,20) plate!:string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(5,32) engineNo?:string;
}
export class CreateVehicleDto extends VehicleDetailsDto {
  @ApiProperty({format:'uuid'}) @IsUUID() providerId!:string;
  @ApiPropertyOptional({format:'uuid'}) @IsOptional() @IsUUID() branchId?:string;
  @ApiProperty() @IsString() @Length(11,24) vin!:string;
  @ApiProperty({example:'450000'}) @Matches(/^[1-9]\d{0,19}$/) dailyPrice!:string;
}
export class EditVehicleDto extends VehicleDetailsDto {
  @ApiProperty() @IsInt() @Min(1) version!:number;
}
export class VehicleVersionDto {
  @ApiProperty() @IsInt() @Min(1) version!:number;
}
export class VehiclePriceDto extends VehicleVersionDto {
  @ApiProperty({example:'450000'}) @Matches(/^[1-9]\d{0,19}$/) dailyPrice!:string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(3,350) reason?:string;
}
export class VehicleReviewDto extends VehicleVersionDto {
  @ApiProperty({enum:reviewActions}) @IsIn(reviewActions) action!:typeof reviewActions[number];
  @ApiProperty() @IsString() @Length(3,500) reason!:string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() resolveDuplicates?:boolean;
}
export class VehicleListingDto extends VehicleVersionDto {
  @ApiProperty({enum:['PUBLISH','PAUSE','ARCHIVE']}) @IsIn(['PUBLISH','PAUSE','ARCHIVE']) action!:'PUBLISH'|'PAUSE'|'ARCHIVE';
}
export class VehicleTransferDto extends VehicleVersionDto {
  @ApiProperty({format:'uuid'}) @IsUUID() toBranchId!:string;
  @ApiProperty() @IsString() @Length(3,500) reason!:string;
}
export class VehicleMediaDto {
  @ApiProperty({format:'binary',type:'string'}) @IsEmpty() file?:unknown;
  @ApiProperty() @Matches(/^[1-9]\d{0,8}$/) version!:string;
  @ApiProperty({enum:['PHOTO','DOCUMENT']}) @IsIn(['PHOTO','DOCUMENT']) kind!:'PHOTO'|'DOCUMENT';
  @ApiProperty() @IsString() @Length(2,120) label!:string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2,120) ownerName?:string;
  @ApiPropertyOptional({enum:OWNERSHIP_RELATION_TYPES}) @IsOptional() @IsIn(OWNERSHIP_RELATION_TYPES) relationType?:typeof OWNERSHIP_RELATION_TYPES[number];
  @ApiPropertyOptional({enum:OWNERSHIP_DOCUMENT_KINDS}) @IsOptional() @IsIn(OWNERSHIP_DOCUMENT_KINDS) documentKind?:typeof OWNERSHIP_DOCUMENT_KINDS[number];
  @ApiPropertyOptional() @IsOptional() @IsDateString() validFrom?:string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() validUntil?:string;
}
export class VehiclePhotoOrderDto extends VehicleVersionDto {
  @ApiProperty({type:[String]}) @IsArray() @ArrayMaxSize(40) @ArrayUnique() @IsUUID(undefined,{each:true}) photoIds!:string[];
  @ApiProperty({format:'uuid'}) @IsUUID() coverId!:string;
}
export class VehicleQueryDto {
  @ApiPropertyOptional({format:'uuid'}) @IsOptional() @IsUUID() branchId?:string;
}
export class VehicleReviewQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsIn(['PENDING_REVIEW','UNDER_REVIEW','NEEDS_RESUBMISSION','APPROVED','REJECTED']) reviewStatus?:string;
  @ApiPropertyOptional({enum:['1']}) @IsOptional() @IsIn(['1']) duplicates?:string;
}
