import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {HOST_DOCUMENT_KINDS, type HostDocumentKind} from '@bonbon/shared';
import {Transform} from 'class-transformer';
import {IsIn, IsOptional, IsString, Length} from 'class-validator';
import {EvidenceMetadataDto, trim} from '../provider-common';

export class RegisterHostDto {
  @ApiProperty({example: 'Nguyễn Văn Giả Lập', description: 'Full legal name matching identity documents (no CCCD number stored)'})
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  legalFullName!: string;

  @ApiPropertyOptional({example: 'TP. Hồ Chí Minh'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(2, 80)
  city?: string;

  @ApiPropertyOptional({example: 'Cung cấp xe tự lái cá nhân sạch sẽ, bảo dưỡng định kỳ.'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(0, 500)
  bio?: string;
}

export class UpdateHostDto {
  @ApiPropertyOptional({example: 'Nguyễn Văn Giả Lập'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(2, 120)
  legalFullName?: string;

  @ApiPropertyOptional({example: 'Hà Nội'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(2, 80)
  city?: string;

  @ApiPropertyOptional({example: 'Cập nhật mô tả hồ sơ chủ xe.'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(0, 500)
  bio?: string;
}

export class CreateHostVerificationDto {
  @ApiPropertyOptional({example: 'Gửi hồ sơ xác minh chủ xe lần đầu'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(0, 500)
  applicantNote?: string;
}

export class AddHostDocumentDto extends EvidenceMetadataDto {
  @ApiProperty({enum: HOST_DOCUMENT_KINDS})
  @IsIn(HOST_DOCUMENT_KINDS)
  kind!: HostDocumentKind;
}

export class HostProfileResponseDto {
  @ApiProperty({format: 'uuid'}) id!: string;
  @ApiProperty({format: 'uuid'}) providerId!: string;
  @ApiProperty({format: 'uuid'}) accountId!: string;
  @ApiProperty() legalFullName!: string;
  @ApiPropertyOptional() city!: string | null;
  @ApiPropertyOptional() bio!: string | null;
  @ApiProperty() registrationStatus!: string;
  @ApiProperty() verificationStatus!: string;
  @ApiPropertyOptional() submittedAt!: Date | null;
  @ApiPropertyOptional() verifiedAt!: Date | null;
  @ApiProperty() version!: number;
}
