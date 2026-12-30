import type {Prisma} from '@prisma/client';
import type {ObligationStatus} from './vehicle-policy';

export const VEHICLE_OBLIGATIONS = Symbol('VEHICLE_OBLIGATIONS');
export interface VehicleObligations {
  // Resolve commitments while holding the same vehicle lock as transfer.
  resolve(tx:Prisma.TransactionClient, vehicleId:string):Promise<ObligationStatus>;
}
