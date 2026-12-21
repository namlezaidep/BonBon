import {Body,Controller,Headers,HttpCode,Module,Post,Req} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {APP_GUARD} from '@nestjs/core';
import {JwtModule} from '@nestjs/jwt';
import {ApiAcceptedResponse,ApiBearerAuth,ApiExcludeEndpoint,ApiNoContentResponse,ApiOkResponse,ApiResponse,ApiTags} from '@nestjs/swagger';
import {Throttle} from '@nestjs/throttler';
import {AuditModule} from '../audit/audit.module';
import {AuthService} from './auth.service';
import {AccessGuard,ActorRequest,JwtAccessStrategy} from './access.guard';
import {AcceptedDto,ConfirmContactDto,ContactDto,HttpErrorDto,LoginDto,MockInboxDto,PasswordChangeDto,RefreshDto,RegistrationDto,TokenDto} from './auth.dto';
import {CurrentUser,Public} from './access.decorators';
import type {Actor} from './access.guard';
import {IdentityService,parseContact} from './identity.service';
import {CONTACT_DELIVERY,LocalMockInbox} from './contact-delivery';
@ApiTags('auth')
@ApiResponse({status:400,type:HttpErrorDto})
@ApiResponse({status:401,type:HttpErrorDto})
@ApiResponse({status:429,type:HttpErrorDto})
@Controller('auth')
export class AuthController {
 constructor(private auth:AuthService,private identity:IdentityService,private inbox:LocalMockInbox){}

 @Post('register') @Public() @HttpCode(202) @Throttle({default:{limit:20,ttl:60000}})
 @ApiAcceptedResponse({type:AcceptedDto}) @ApiResponse({status:409,type:HttpErrorDto})
 register(@Body() body:RegistrationDto,@Req() req:ActorRequest) {
  return this.identity.register(body.contact,body.password,req.correlationId);
 }

 @Post('verification/request') @Public() @HttpCode(202) @Throttle({default:{limit:10,ttl:60000}}) @ApiAcceptedResponse({type:AcceptedDto})
 verificationRequest(@Body() body:ContactDto,@Req() req:ActorRequest) {
  return this.identity.requestCode(body.contact,'VERIFY',req.correlationId);
 }

 @Post('verify') @Public() @HttpCode(204) @Throttle({default:{limit:20,ttl:60000}}) @ApiNoContentResponse()
 async verify(@Body() body:ConfirmContactDto,@Req() req:ActorRequest) {
  await this.identity.confirm(body.contact,body.code,body.password,'VERIFY',req.correlationId);
 }

 @Post('login') @Public() @HttpCode(200) @Throttle({default:{limit:25,ttl:60000}}) @ApiOkResponse({type:TokenDto})
 login(@Body() body:LoginDto,@Req() req:ActorRequest){return this.auth.login(body.contact,body.password,req.correlationId);}
 @Post('refresh') @Public() @HttpCode(200) @Throttle({default:{limit:20,ttl:60000}}) @ApiOkResponse({type:TokenDto})
 refresh(@Body() body:RefreshDto,@Req() req:ActorRequest){return this.auth.refresh(body.refreshToken,req.correlationId);}
 @Post('logout') @HttpCode(204) @ApiBearerAuth() @ApiNoContentResponse()
 async logout(@CurrentUser() actor:Actor,@Req() req:ActorRequest){
  await this.auth.logout(actor.accountId,actor.sessionId,req.correlationId);
 }
 @Post('logout-all') @HttpCode(204) @ApiBearerAuth() @ApiNoContentResponse()
 async logoutAll(@CurrentUser() actor:Actor,@Req() req:ActorRequest){
  await this.auth.logoutAll(actor.accountId,req.correlationId);
 }
 @Post('password-reset') @Public() @HttpCode(202) @Throttle({default:{limit:10,ttl:60000}}) @ApiAcceptedResponse({type:AcceptedDto})
 requestReset(@Body() body:ContactDto,@Req() req:ActorRequest) {
  return this.identity.requestCode(body.contact,'RESET',req.correlationId);
 }
 @Post('password-reset/confirm') @Public() @HttpCode(204) @Throttle({default:{limit:15,ttl:60000}}) @ApiNoContentResponse()
 async confirmReset(@Body() body:ConfirmContactDto,@Req() req:ActorRequest) {
  await this.identity.confirm(body.contact,body.code,body.password,'RESET',req.correlationId);
 }
 @Post('password/change') @HttpCode(204) @ApiBearerAuth() @ApiNoContentResponse()
 async change(@Body() body:PasswordChangeDto,@CurrentUser() actor:Actor,@Req() req:ActorRequest) {
  await this.identity.changePassword(actor.accountId,actor.sessionId,body.currentPassword,body.password,req.correlationId);
 }
 @Post('mock-inbox') @Public() @HttpCode(200) @ApiExcludeEndpoint()
 localMessage(@Body() body:MockInboxDto,@Headers('x-bonbon-mock-key') key:string|undefined) {
  return this.inbox.read(parseContact(body.contact),body.purpose,key);
 }
}
@Module({imports:[AuditModule,JwtModule.registerAsync({inject:[ConfigService],useFactory:(config:ConfigService)=>({secret:config.getOrThrow<string>('JWT_SECRET'),signOptions:{algorithm:'HS256',issuer:'bonbon-local',audience:'bonbon-api'}})})],controllers:[AuthController],
 providers:[AuthService,IdentityService,JwtAccessStrategy,LocalMockInbox,{provide:CONTACT_DELIVERY,useExisting:LocalMockInbox},
  {provide:APP_GUARD,useClass:AccessGuard}],
 exports:[IdentityService]})
export class AuthModule {}
