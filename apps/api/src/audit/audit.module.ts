import {Injectable,Module} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {PrismaService} from '../database/prisma.module';
@Injectable()
export class AuditService {
 constructor(private db:PrismaService){}
 record(client:Prisma.TransactionClient, input:{actorId?:string;correlationId:string;action:string;resourceId?:string;resourceType?:string;detail?:Prisma.InputJsonValue}){
  return client.auditEvent.create({data:{id:randomUUID(),actorId:input.actorId,correlationId:input.correlationId,action:input.action,resourceType:input.resourceType??'session',resourceId:input.resourceId,detail:input.detail??{}}});
 }
 async denied(correlationId:string){await this.record(this.db,{correlationId,action:'AUTH_DENIED'});}
}
@Module({providers:[AuditService],exports:[AuditService]})
export class AuditModule {}
