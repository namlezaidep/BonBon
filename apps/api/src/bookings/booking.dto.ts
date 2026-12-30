import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {Transform} from 'class-transformer';
import {ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min} from 'class-validator';
import {bookingStates} from './booking-state';

export class CreateBookingDto {
  @ApiProperty({format:'uuid'}) @IsUUID() vehicleId!:string;
  @ApiProperty({format:'uuid'}) @IsUUID() requestKey!:string;
  @ApiProperty({format:'date'}) @Matches(/^[1-9]\d{3}-\d{2}-\d{2}$/) startDate!:string;
  @ApiProperty({format:'date'}) @Matches(/^[1-9]\d{3}-\d{2}-\d{2}$/) endDate!:string;
  @ApiProperty({format:'uuid'}) @IsUUID() priceVersionId!:string;
  @ApiProperty({type:[String]}) @IsArray() @ArrayNotEmpty() @ArrayMaxSize(14) @ArrayUnique()
  @IsUUID(undefined,{each:true}) policyVersionIds!:string[];
}

export class RejectBookingDto {
  @ApiProperty() @IsString() @Length(3,350) reason!:string;
}

export class BookingListDto {
  @ApiPropertyOptional({enum:bookingStates}) @IsOptional() @IsIn(bookingStates) status?:typeof bookingStates[number];
  @ApiPropertyOptional()
  @Transform(({value})=>typeof value==='string'?value.trim().toUpperCase():value)
  @IsOptional() @Matches(/^BB-[A-F0-9]{32}$/) code?:string;
  @ApiPropertyOptional({format:'uuid'}) @IsOptional() @IsUUID() before?:string;
  @ApiPropertyOptional({minimum:1,maximum:50,default:20})
  @Transform(({value})=>typeof value==='string'&&/^\d{1,2}$/.test(value)?Number(value):value)
  @IsOptional() @IsInt() @Min(1) @Max(50) limit?:number;
}
