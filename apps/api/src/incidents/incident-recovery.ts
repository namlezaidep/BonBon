import {ConflictException} from '@nestjs/common';
import type {Prisma} from '@prisma/client';
import {reconcileRecovery, type RecoveryInput} from './incident-state';

const big = (value: {toString(): string} | null) => (value === null ? null : BigInt(value.toString()));

export async function loadRecovery(tx: Prisma.TransactionClient, incidentId: string, excludeDeductionId?: string): Promise<RecoveryInput> {
  const [costs, deductions, claims] = await Promise.all([
    tx.incidentCostRecord.findMany({where: {incidentId}, select: {id: true, kind: true, amount: true, supersedesId: true}}),
    tx.depositDeduction.findMany({
      where: {incidentId, ...(excludeDeductionId ? {id: {not: excludeDeductionId}} : {})},
      select: {id: true, status: true, proposedAmount: true, approvedAmount: true},
    }),
    tx.insuranceClaim.findMany({where: {incidentId}, select: {status: true, confirmedAmount: true, receivedAmount: true}}),
  ]);
  return {
    costs: costs.map((row) => ({...row, amount: big(row.amount)!})),
    deductions: deductions.map((row) => ({...row, proposedAmount: big(row.proposedAmount)!, approvedAmount: big(row.approvedAmount)})),
    claims: claims.map((row) => ({...row, confirmedAmount: big(row.confirmedAmount), receivedAmount: big(row.receivedAmount)})),
  };
}

/**
 * Refuses an amount that, with every other deposit, insurance, customer and provider contribution on the incident,
 * would exceed the documented loss. Used by the deduction workflow at proposal, review and dispute resolution.
 */
export async function assertWithinDocumentedLoss(
  tx: Prisma.TransactionClient, incidentId: string, amount: bigint, excludeDeductionId?: string,
) {
  await tx.$queryRaw`SELECT id FROM vehicle_incident WHERE id=${incidentId}::uuid FOR UPDATE`;
  const recovery = reconcileRecovery(await loadRecovery(tx, incidentId, excludeDeductionId));
  if (amount > recovery.remaining) throw new ConflictException();
}
