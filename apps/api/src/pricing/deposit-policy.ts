import {Injectable} from '@nestjs/common';
import type {Prisma} from '@prisma/client';

export const DEPOSIT_POLICY = Symbol('DEPOSIT_POLICY');
export interface DepositPolicy {
  /** Runs inside the booking transaction. The result is frozen into the booking price snapshot. */
  resolve(tx: Prisma.TransactionClient, booking: {
    vehicleId: string; policies: {category: string; policyVersionId: string}[];
  }): Promise<{amount: string; policyVersionId: string} | null>;
}

/** AP02 OWNER_APPROVAL_REQUIRED: no approved deposit table exists, so bookings carry no deposit and checkout stays closed. */
@Injectable()
export class UnapprovedDepositPolicy implements DepositPolicy {
  async resolve(): ReturnType<DepositPolicy['resolve']> {
    return null;
  }
}
