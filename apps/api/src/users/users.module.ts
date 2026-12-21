import {Body,Controller,Get,HttpCode,Module,Post,Req,UnauthorizedException} from '@nestjs/common';
import {ApiAcceptedResponse,ApiBearerAuth,ApiOkResponse,ApiProperty,ApiResponse,ApiTags} from '@nestjs/swagger';
import {RolesModule,RolesService} from '../roles/roles.module';
import {AuthModule} from '../auth/auth.module';
import {CurrentUser} from '../auth/access.decorators';
import type {Actor,ActorRequest} from '../auth/access.guard';
import {AcceptedDto,ContactDto,HttpErrorDto} from '../auth/auth.dto';
import {IdentityService} from '../auth/identity.service';
import {PrismaService} from '../database/prisma.module';

class ProfileContactDto {
 @ApiProperty({enum:['EMAIL','PHONE']}) kind!:string;
 @ApiProperty({example:'c***@example.invalid'}) masked!:string;
 @ApiProperty() verified!:boolean;
}
export class MeDto {
 @ApiProperty({format:'uuid'}) id!:string;
 @ApiProperty({type:[String]}) roles!:string[];
 @ApiProperty({type:[ProfileContactDto]}) contacts!:ProfileContactDto[];
 @ApiProperty({format:'date-time'}) createdAt!:Date;
}

function mask(kind:string,value:string) {
 if(kind==='PHONE') return '***'+value.slice(-4);
 return value.slice(0,1)+'***'+value.slice(value.lastIndexOf('@'));
}

@ApiTags('users') @ApiBearerAuth() @ApiResponse({status:401,type:HttpErrorDto})
@Controller('me')
export class UsersController {
 constructor(private roles:RolesService,private identity:IdentityService,private db:PrismaService) {}

 @Get() @ApiOkResponse({type:MeDto})
 async me(@CurrentUser() actor:Actor):Promise<MeDto> {
  const account=await this.db.account.findFirst({where:{id:actor.accountId,status:'ACTIVE'},
   select:{id:true,createdAt:true,contacts:{orderBy:{createdAt:'asc'},select:{kind:true,normalized:true,verifiedAt:true}}}});
  if(!account) throw new UnauthorizedException();
  const roles=await this.roles.globalRoles(account.id);
  return {id:account.id,createdAt:account.createdAt,roles,contacts:account.contacts.map(contact=>({
   kind:contact.kind,masked:mask(contact.kind,contact.normalized),verified:Boolean(contact.verifiedAt),
  }))};
 }

 @Post('contacts') @HttpCode(202) @ApiAcceptedResponse({type:AcceptedDto}) @ApiResponse({status:409,type:HttpErrorDto})
 addContact(@CurrentUser() actor:Actor,@Body() body:ContactDto,@Req() req:ActorRequest) {
  return this.identity.addContact(actor,body.contact,req.correlationId);
 }
}

@Module({imports:[AuthModule,RolesModule],controllers:[UsersController]})
export class UsersModule {}
