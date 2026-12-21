import {createParamDecorator,ExecutionContext,SetMetadata} from '@nestjs/common';
import type {ActorRequest} from './access.guard';

export const PUBLIC_ROUTE=Symbol('PUBLIC_ROUTE');
export const Public=()=>SetMetadata(PUBLIC_ROUTE,true);
export const CurrentUser=createParamDecorator((_value:unknown,ctx:ExecutionContext)=>
 ctx.switchToHttp().getRequest<ActorRequest>().actor);
