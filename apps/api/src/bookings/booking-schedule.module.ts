import {Injectable, Module} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../database/prisma.module';
import type {Occupancy, RentalWindow, ScheduleReader} from '../search/availability';
import type {VehicleObligations} from '../vehicles/vehicle-obligations';

@Injectable()
export class BookingSchedule implements ScheduleReader, VehicleObligations {
  constructor(private readonly db:PrismaService) {}

  async read(vehicleIds:readonly string[],window:RentalWindow) {
    if (!vehicleIds.length) return {complete:true,records:[]};
    const ids=Prisma.join(vehicleIds.map(id=>Prisma.sql`${id}::uuid`));
    const records=await this.db.$queryRaw<Occupancy[]>(Prisma.sql`
      SELECT r.vehicle_id AS "vehicleId", r.start_at AS start, r.end_at AS "end",
        b.status, r.released_at AS "releasedAt"
      FROM booking_reservation r JOIN booking b ON b.id=r.booking_id
      WHERE r.vehicle_id IN (${ids}) AND r.released_at IS NULL
        AND tstzrange(r.start_at,r.end_at,'[)') && tstzrange(${window.start}::timestamptz,${window.end}::timestamptz,'[)')
    `);
    return {complete:true,records};
  }

  async resolve(tx:Prisma.TransactionClient,vehicleId:string) {
    const booking=await tx.booking.findFirst({
      where:{vehicleId,status:{in:['REQUESTED','APPROVED_AWAITING_PAYMENT','CONFIRMED','IN_PROGRESS','RETURN_PENDING_INSPECTION']}},
      select:{id:true},
    });
    return booking?'ACTIVE' as const:'CLEAR' as const;
  }
}

@Module({providers:[BookingSchedule],exports:[BookingSchedule]})
export class BookingScheduleModule {}
