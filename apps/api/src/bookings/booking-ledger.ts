import {Injectable} from '@nestjs/common';
import type {Booking,Prisma} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {AuditService} from '../audit/audit.module';

@Injectable()
export class BookingLedger {
  constructor(private readonly audit:AuditService) {}

  async record(tx:Prisma.TransactionClient,booking:Booking,action:string,correlationId:string,
    options:{actorId?:string;fromStatus?:string;reason?:string;audience?:'BOTH'|'PROVIDER'|'SYSTEM'}={}) {
    const {actorId,fromStatus,reason,audience='BOTH'}=options;
    await tx.bookingEvent.create({data:{
      id:randomUUID(),bookingId:booking.id,actorId,action,fromStatus,toStatus:booking.status,
      reason,correlationId,audience,
    }});
    await this.audit.record(tx,{actorId,action:'BOOKING_'+action,resourceType:'booking',resourceId:booking.id,correlationId,
      detail:{fromStatus:fromStatus??null,toStatus:booking.status,reason:reason??null},
    });
  }
}
