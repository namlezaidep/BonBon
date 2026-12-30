import {Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnApplicationShutdown} from '@nestjs/common';
import type {Prisma} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {PrismaService} from '../database/prisma.module';
import type {RentalWindow} from '../search/availability';
import {BookingLedger} from './booking-ledger';
import {bookingTransition} from './booking-state';

export async function lockBookingVehicle(tx:Prisma.TransactionClient,vehicleId:string) {
  const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM vehicle WHERE id=${vehicleId}::uuid FOR UPDATE`;
  if (!rows.length) throw new NotFoundException();
}

export async function bookingTime(tx:Prisma.TransactionClient) {
  const [row]=await tx.$queryRaw<{now:Date;dayStart:Date}[]>`
    SELECT clock_timestamp() AS now,
      (date_trunc('day',clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')
        AT TIME ZONE 'Asia/Ho_Chi_Minh') AS "dayStart"
  `;
  return row;
}

@Injectable()
export class BookingClock implements OnApplicationBootstrap,OnApplicationShutdown {
  private readonly log=new Logger(BookingClock.name);
  private timer?:ReturnType<typeof setInterval>;
  private running=false;

  constructor(private readonly db:PrismaService,private readonly ledger:BookingLedger) {}

  onApplicationBootstrap() {
    this.timer=setInterval(()=>{void this.runBatch().catch(()=>this.log.error('Booking expiry sweep failed'));},10_000);
    this.timer.unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  // Every mutation takes the vehicle lock first. Scope stays stable while resolving holds.
  async reconcileLocked(tx:Prisma.TransactionClient,vehicleId:string,correlationId:string,window?:RentalWindow) {
    const common={vehicleId,status:'APPROVED_AWAITING_PAYMENT',
      ...(window?{startAt:{lt:window.end},endAt:{gt:window.start}}:{})};
    const unresolved=await tx.booking.findMany({
      where:{...common,clockStatus:{in:['PENDING_COMMIT_TIMESTAMP','CLOCK_EXCEPTION']}},
      orderBy:{id:'asc'},take:50,
    });
    for (const booking of unresolved) {
      const count=await tx.$executeRaw`
        UPDATE booking b SET approved_at=proof.at, payment_expires_at=proof.at+interval '30 minutes',
          clock_status='READY',clock_checked_at=clock_timestamp(),updated_at=clock_timestamp()
        FROM (
          SELECT CASE WHEN current_setting('track_commit_timestamp')='on'
            THEN pg_xact_commit_timestamp(m.xmin) END AS at
          FROM booking_approval_marker m WHERE m.booking_id=${booking.id}::uuid
        ) proof WHERE b.id=${booking.id}::uuid AND b.approved_at IS NULL AND proof.at IS NOT NULL
      `;
      if (count) {
        const ready=await tx.booking.findUniqueOrThrow({where:{id:booking.id}});
        await this.ledger.record(tx,ready,'PAYMENT_WINDOW_READY',correlationId,{fromStatus:booking.status});
      } else {
        const failed=await tx.booking.update({where:{id:booking.id},data:{
          clockStatus:'CLOCK_EXCEPTION',clockCheckedAt:(await bookingTime(tx)).now,
        }});
        if (booking.clockStatus!=='CLOCK_EXCEPTION') {
          await this.ledger.record(tx,failed,'CLOCK_EXCEPTION',correlationId,{fromStatus:booking.status,audience:'SYSTEM'});
          this.log.warn('Approval commit proof unavailable for booking '+booking.id);
        }
      }
    }

    const overdue=await tx.booking.findMany({
      where:{...common,clockStatus:'READY',paymentExpiresAt:{lt:(await bookingTime(tx)).now}},
      orderBy:{paymentExpiresAt:'asc'},take:50,
    });
    for (const booking of overdue) {
      const next=bookingTransition(booking.status,'EXPIRE');
      if (!next) continue;
      // Use PostgreSQL clock and timestamp comparison at full microsecond precision.
      const expired=await tx.$executeRaw`
        UPDATE booking SET status=${next}, updated_at=clock_timestamp()
        WHERE id=${booking.id}::uuid AND status='APPROVED_AWAITING_PAYMENT'
          AND clock_status='READY' AND clock_timestamp()>payment_expires_at
      `;
      if (!expired) continue;
      const released=await tx.$executeRaw`
        UPDATE booking_reservation SET released_at=clock_timestamp()
        WHERE booking_id=${booking.id}::uuid AND released_at IS NULL
      `;
      if (released!==1) throw new Error('Missing active booking reservation');
      // Coordinate open payments under the same vehicle -> booking lock transaction.
      const openPayments=await tx.$queryRaw<{id:string}[]>`
        UPDATE payment SET status='EXPIRED', expired_at=clock_timestamp(), updated_at=clock_timestamp()
        WHERE booking_id=${booking.id}::uuid AND status IN ('CREATED','PENDING','PROCESSING')
        RETURNING id
      `;
      for (const p of openPayments) {
        await tx.$executeRaw`
          UPDATE payment_allocation SET status='EXPIRED', updated_at=clock_timestamp()
          WHERE payment_id=${p.id}::uuid AND status='PENDING'
        `;
        await tx.$executeRaw`
          UPDATE payment_attempt SET status='EXPIRED', completed_at=clock_timestamp()
          WHERE payment_id=${p.id}::uuid AND status IN ('CREATED','PENDING','PROCESSING')
        `;
      }
      await this.ledger.record(tx,{...booking,status:next},'EXPIRED',correlationId,{fromStatus:booking.status});
    }
    return overdue.length;
  }

  reconcile(vehicleId:string,correlationId:string) {
    return this.db.$transaction(async tx=>{
      await lockBookingVehicle(tx,vehicleId);
      return this.reconcileLocked(tx,vehicleId,correlationId);
    });
  }

  async runBatch() {
    if (this.running) return;
    this.running=true;
    try {
      const rows=await this.db.$queryRaw<{vehicleId:string}[]>`
        SELECT vehicle_id AS "vehicleId" FROM booking
        WHERE status='APPROVED_AWAITING_PAYMENT' AND (
          payment_expires_at<clock_timestamp()
          OR clock_status='PENDING_COMMIT_TIMESTAMP'
          OR (clock_status='CLOCK_EXCEPTION' AND clock_checked_at<clock_timestamp()-interval '1 minute')
        )
        GROUP BY vehicle_id ORDER BY min(COALESCE(payment_expires_at,created_at)) LIMIT 30
      `;
      for (const row of rows) {
        await this.reconcile(row.vehicleId,randomUUID()).catch(()=>this.log.error('Hold reconciliation failed'));
      }
    } finally {this.running=false;}
  }
}
