import {ApiPropertyOptional} from '@nestjs/swagger';
import {Transform} from 'class-transformer';
import {IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min} from 'class-validator';

const trimmed = ({value}: {value: unknown}) => typeof value === 'string' ? value.trim() || undefined : value;
const integer = ({value}: {value: unknown}) => typeof value === 'string' && /^[1-9]\d{0,5}$/.test(value) ? Number(value) : value;
const price = /^(?:0|[1-9]\d{0,19})$/;
const date = /^[1-9]\d{3}-\d{2}-\d{2}$/;

export class RentalDatesQuery {
  @ApiPropertyOptional({format: 'date'})
  @IsOptional() @Matches(date) startDate?: string;

  @ApiPropertyOptional({format: 'date'})
  @IsOptional() @Matches(date) endDate?: string;

  @ApiPropertyOptional()
  @Transform(trimmed) @IsOptional() @IsString() @MaxLength(120) location?: string;
}

export class VehicleSearchQuery extends RentalDatesQuery {
  @ApiPropertyOptional()
  @Transform(trimmed) @IsOptional() @IsString() @MaxLength(120) keyword?: string;

  @ApiPropertyOptional({description: 'Existing brand text'})
  @Transform(trimmed) @IsOptional() @IsString() @MaxLength(60) brand?: string;

  @ApiPropertyOptional()
  @Transform(trimmed) @IsOptional() @IsString() @MaxLength(60) model?: string;

  @ApiPropertyOptional()
  @Transform(trimmed) @IsOptional() @IsString() @MaxLength(60) category?: string;

  @ApiPropertyOptional()
  @Transform(trimmed) @IsOptional() @IsString() @MaxLength(60) transmission?: string;

  @ApiPropertyOptional()
  @Transform(trimmed) @IsOptional() @IsString() @MaxLength(60) fuelType?: string;

  @ApiPropertyOptional()
  @Transform(integer) @IsOptional() @IsInt() @Min(1) @Max(100) seats?: number;

  @ApiPropertyOptional({type: String})
  @IsOptional() @Matches(price) minPrice?: string;

  @ApiPropertyOptional({type: String})
  @IsOptional() @Matches(price) maxPrice?: string;

  @ApiPropertyOptional({enum: ['C2C', 'B2C']})
  @IsOptional() @IsIn(['C2C', 'B2C']) providerType?: 'C2C' | 'B2C';

  @ApiPropertyOptional({enum: ['price', 'updated', 'name']})
  @IsOptional() @IsIn(['price', 'updated', 'name']) sortBy?: 'price' | 'updated' | 'name';

  @ApiPropertyOptional({enum: ['asc', 'desc']})
  @IsOptional() @IsIn(['asc', 'desc']) sortOrder?: 'asc' | 'desc';

  @ApiPropertyOptional({default: 1, maximum: 1000})
  @Transform(integer) @IsOptional() @IsInt() @Min(1) @Max(1000) page?: number;

  @ApiPropertyOptional({default: 12, maximum: 24})
  @Transform(integer) @IsOptional() @IsInt() @Min(1) @Max(24) limit?: number;
}

export class VehicleAvailabilityQuery extends RentalDatesQuery {
  @ApiPropertyOptional({format: 'uuid'})
  @IsOptional() @IsUUID() vehicleId?: string;

  @ApiPropertyOptional({default: 1, maximum: 1000})
  @Transform(integer) @IsOptional() @IsInt() @Min(1) @Max(1000) page?: number;

  @ApiPropertyOptional({default: 12, maximum: 24})
  @Transform(integer) @IsOptional() @IsInt() @Min(1) @Max(24) limit?: number;
}
