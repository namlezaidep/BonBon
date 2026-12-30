import {ConflictException} from '@nestjs/common';
import type {Prisma} from '@prisma/client';

/** Call while holding the vehicle row lock: flags are created and released under the same lock. */
export async function assertVehicleSafe(tx: Prisma.TransactionClient, vehicleId: string) {
  if (await tx.vehicleSafetyFlag.findFirst({where: {vehicleId, releasedAt: null}, select: {id: true}})) throw new ConflictException();
}
