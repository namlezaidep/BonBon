import {CanActivate,ExecutionContext,Injectable,UnauthorizedException} from '@nestjs/common';
import {JwtService} from '@nestjs/jwt';
import {Reflector} from '@nestjs/core';
import {PrismaService} from '../database/prisma.module';
import {PUBLIC_ROUTE} from './access.decorators';
import {activeSessionWindow} from './session-policy';
import type {Request} from 'express';
export type Actor={accountId:string;sessionId:string};
export interface ActorRequest extends Request {actor:Actor;correlationId:string}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
@Injectable()
export class JwtAccessStrategy {
 constructor(private jwt:JwtService,private db:PrismaService){}
 async authenticate(value:string|undefined):Promise<Actor>{
  if(!value?.startsWith('Bearer '))throw new UnauthorizedException();
  let claims:{sub:string;sid:string;exp:number;iat:number};
  try{claims=await this.jwt.verifyAsync(value.slice(7),{algorithms:['HS256'],issuer:'bonbon-local',audience:'bonbon-api'});}
  catch{throw new UnauthorizedException();}
  if(typeof claims.sub!=='string'||typeof claims.sid!=='string'||!UUID.test(claims.sub)||!UUID.test(claims.sid)||
     !Number.isInteger(claims.exp)||!Number.isInteger(claims.iat)||claims.exp<=claims.iat)throw new UnauthorizedException();
  const s=await this.db.session.findFirst({where:{id:claims.sid,accountId:claims.sub,...activeSessionWindow(new Date()),
   account:{status:'ACTIVE'}},select:{id:true}});
  if(!s)throw new UnauthorizedException();
  return {accountId:claims.sub,sessionId:claims.sid};
 }
}

@Injectable()
export class AccessGuard implements CanActivate {
 constructor(private readonly strategy:JwtAccessStrategy,private readonly reflector:Reflector) {}
 async canActivate(ctx:ExecutionContext) {
  if(this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE,[ctx.getHandler(),ctx.getClass()])) return true;
  const req=ctx.switchToHttp().getRequest<ActorRequest>();
  req.actor=await this.strategy.authenticate(req.headers.authorization);
  return true;
 }
}
