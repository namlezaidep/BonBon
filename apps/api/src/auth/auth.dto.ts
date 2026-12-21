import {ApiProperty} from '@nestjs/swagger';
import {IsIn,IsString,Length,Matches} from 'class-validator';
export class ContactDto {
 @ApiProperty({example:'customer@example.invalid',description:'Email or international/local phone'}) @IsString() @Length(3,254) contact!:string;
}
export class RegistrationDto extends ContactDto {
 @ApiProperty({format:'password',writeOnly:true,minLength:12,maxLength:128}) @IsString() @Length(12,128) password!:string;
}
export class ConfirmContactDto extends RegistrationDto {
 @ApiProperty({writeOnly:true,description:'One-time code delivered through the configured provider'}) @IsString() @Matches(/^[a-f0-9]{64}$/) code!:string;
}
export class PasswordChangeDto {
 @ApiProperty({format:'password',writeOnly:true,minLength:1,maxLength:128}) @IsString() @Length(1,128) currentPassword!:string;
 @ApiProperty({format:'password',writeOnly:true,minLength:12,maxLength:128}) @IsString() @Length(12,128) password!:string;
}
export class MockInboxDto extends ContactDto {
 @IsIn(['VERIFY','RESET']) purpose!:'VERIFY'|'RESET';
}
export class AcceptedDto {
 @ApiProperty({example:true}) accepted!:boolean;
}
export class HttpErrorDto {
 @ApiProperty({example:'HTTP_400'}) code!:string;
 @ApiProperty({example:'Invalid request'}) message!:string;
 @ApiProperty({format:'uuid'}) correlationId!:string;
}
export class LoginDto {
 @ApiProperty({example:'customer@example.invalid'}) @IsString() @Length(3,254) contact!:string;
 @ApiProperty({format:'password',writeOnly:true,minLength:1,maxLength:128}) @IsString() @Length(1,128) password!:string;
}
export class RefreshDto {
 @ApiProperty({writeOnly:true,description:'Opaque local refresh token'}) @IsString() @Matches(/^[a-f0-9]{64}$/) refreshToken!:string;
}
export class TokenDto {
 @ApiProperty() accessToken!:string;
 @ApiProperty() refreshToken!:string;
 @ApiProperty({example:'Bearer'}) tokenType!:string;
 @ApiProperty({example:600}) expiresIn!:number;
 @ApiProperty({example:86400,description:'Remaining refresh lifetime for this rotation'}) refreshExpiresIn!:number;
}
