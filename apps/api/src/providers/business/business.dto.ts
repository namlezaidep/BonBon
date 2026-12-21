import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {
  BUSINESS_DOCUMENT_KINDS,
  BUSINESS_POSITIONS,
  type BusinessDocumentKind,
  type BusinessPosition,
} from '@bonbon/shared';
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
  ValidateNested,
} from 'class-validator';
import {EvidenceMetadataDto, trim} from '../provider-common';

export class RegisterBusinessDto {
  @ApiProperty({example: 'Công ty TNHH Thuê Xe BonBon Giả Lập'})
  @Transform(trim)
  @IsString()
  @Length(2, 160)
  legalName!: string;

  @ApiProperty({example: '0312345678'})
  @Transform(trim)
  @IsString()
  @Length(8, 20)
  taxCode!: string;

  @ApiProperty({example: '123 Đường Mẫu, Quận 1, TP. Hồ Chí Minh'})
  @Transform(trim)
  @IsString()
  @Length(5, 250)
  registeredAddress!: string;

  @ApiProperty({example: 'Trần Thị Đại Diện'})
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  representativeName!: string;

  @ApiPropertyOptional({example: 'doanhnghiep@example.invalid'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(3, 254)
  contactEmail?: string;

  @ApiPropertyOptional({example: '0901234567'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(8, 20)
  contactPhone?: string;
}

export class UpdateBusinessDto {
  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(2, 160)
  legalName?: string;

  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(5, 250)
  registeredAddress?: string;

  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(2, 120)
  representativeName?: string;

  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(3, 254)
  contactEmail?: string;

  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(8, 20)
  contactPhone?: string;
}

export class CreateBusinessVerificationDto {
  @ApiPropertyOptional({example: 'Hồ sơ pháp lý doanh nghiệp giả lập'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(0, 500)
  applicantNote?: string;
}

export class AddBusinessDocumentDto extends EvidenceMetadataDto {
  @ApiProperty({enum: BUSINESS_DOCUMENT_KINDS})
  @IsIn(BUSINESS_DOCUMENT_KINDS)
  kind!: BusinessDocumentKind;
}

export class CreateBranchDto {
  @ApiProperty({example: 'CN-Q1'})
  @Transform(trim)
  @IsString()
  @Length(2, 32)
  code!: string;

  @ApiProperty({example: 'Chi nhánh Quận 1'})
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  name!: string;

  @ApiProperty({example: '456 Đường Mẫu, Quận 1, TP. Hồ Chí Minh'})
  @Transform(trim)
  @IsString()
  @Length(5, 250)
  address!: string;

  @ApiPropertyOptional({example: '0902345678'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(8, 20)
  phone?: string;

  @ApiPropertyOptional({format: 'uuid'})
  @IsOptional()
  @IsUUID()
  managerAccountId?: string;
}

export class UpdateBranchDto {
  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(2, 120)
  name?: string;

  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(5, 250)
  address?: string;

  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(8, 20)
  phone?: string;

  @ApiPropertyOptional({format: 'uuid'})
  @IsOptional()
  @IsUUID()
  managerAccountId?: string;
}

export class DeactivateBranchDto {
  @ApiProperty({example: 'Ngừng vận hành chi nhánh theo kế hoạch quý'})
  @Transform(trim)
  @IsString()
  @Length(5, 300)
  reason!: string;
}

const INVITABLE_POSITIONS = ['MANAGER', 'VEHICLE_MANAGER', 'BOOKING_STAFF', 'HANDOVER_STAFF'] as const;

export class ProposedBranchAssignmentDto {
  @ApiProperty({format: 'uuid'})
  @IsUUID()
  branchId!: string;

  @ApiProperty({enum: INVITABLE_POSITIONS, description: 'OWNER cannot be granted via invitation'})
  @IsIn(INVITABLE_POSITIONS)
  position!: Exclude<BusinessPosition, 'OWNER'>;
}

export class InviteEmployeeDto {
  @ApiProperty({example: 'nhanvien@example.invalid', description: 'Verified email or phone contact of invitee'})
  @Transform(trim)
  @IsString()
  @Length(3, 254)
  contact!: string;

  @ApiProperty({type: [ProposedBranchAssignmentDto]})
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({each: true})
  @Type(() => ProposedBranchAssignmentDto)
  assignments!: ProposedBranchAssignmentDto[];
}

export class RespondInvitationDto {
  @ApiProperty({example: '64-hex-token'})
  @Transform(trim)
  @IsString()
  @Length(32, 128)
  token!: string;
}

export class AssignBranchPositionDto {
  @ApiProperty({format: 'uuid'})
  @IsUUID()
  branchId!: string;

  @ApiProperty({enum: BUSINESS_POSITIONS})
  @IsIn(BUSINESS_POSITIONS)
  position!: BusinessPosition;

  @ApiPropertyOptional({example: 'Phân công quản lý xe tại chi nhánh'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(3, 300)
  reason?: string;
}

export class ChangeAssignmentPositionDto {
  @ApiProperty({enum: BUSINESS_POSITIONS})
  @IsIn(BUSINESS_POSITIONS)
  position!: BusinessPosition;

  @ApiProperty({example: 'Điều chuyển vị trí nhân sự theo phân công mới'})
  @Transform(trim)
  @IsString()
  @Length(5, 300)
  reason!: string;
}

export class EmployeeActionReasonDto {
  @ApiProperty({example: 'Cập nhật trạng thái phân quyền nhân viên'})
  @Transform(trim)
  @IsString()
  @Length(5, 300)
  reason!: string;
}

export class SetOwnerFlagDto {
  @ApiProperty()
  @IsBoolean()
  isOwner!: boolean;

  @ApiProperty({example: 'Cập nhật quyền đồng sở hữu doanh nghiệp'})
  @Transform(trim)
  @IsString()
  @Length(5, 300)
  reason!: string;
}
