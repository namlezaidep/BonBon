import {createHash} from 'node:crypto';

export const contractStatuses = [
  'DRAFT',
  'PENDING_CUSTOMER_ACCEPTANCE',
  'ACTIVE',
  'SUPERSEDED',
  'CANCELLED',
  'COMPLETED',
] as const;

export const handoverStatuses = [
  'DRAFT',
  'PROVIDER_CONFIRMED',
  'HANDOVER_COMPLETED',
  'EXCEPTION',
] as const;

export const returnStatuses = [
  'DRAFT',
  'PROVIDER_CONFIRMED',
  'RETURN_COMPLETED',
  'NEEDS_EVIDENCE',
  'EXCEPTION',
] as const;

export function hashContractSnapshot(snapshot: Record<string, unknown>): string {
  const canonical = JSON.stringify(sortDeep(snapshot));
  return createHash('sha256').update(Buffer.from(canonical, 'utf-8')).digest('hex');
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = sortDeep((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

export interface ConditionSnapshot {
  odometerKm?: number | null;
  fuelOrBatteryPct?: number | null;
  damages?: string[];
  accessories?: string[];
}

export interface ConditionComparison {
  odometerDeltaKm: number | null;
  fuelDeltaPct: number | null;
  preExistingDamages: string[];
  newDamages: string[];
  missingAccessories: string[];
  hasIssues: boolean;
}

export function compareHandoverAndReturn(
  handover: ConditionSnapshot,
  returned: ConditionSnapshot,
): ConditionComparison {
  const odoDelta =
    typeof handover.odometerKm === 'number' && typeof returned.odometerKm === 'number'
      ? returned.odometerKm - handover.odometerKm
      : null;
  const fuelDelta =
    typeof handover.fuelOrBatteryPct === 'number' && typeof returned.fuelOrBatteryPct === 'number'
      ? returned.fuelOrBatteryPct - handover.fuelOrBatteryPct
      : null;
  const beforeDamages = new Set((handover.damages ?? []).map((d) => d.trim()).filter(Boolean));
  const afterDamages = (returned.damages ?? []).map((d) => d.trim()).filter(Boolean);
  const newDamages = afterDamages.filter((d) => !beforeDamages.has(d));

  const beforeAcc = (handover.accessories ?? []).map((a) => a.trim()).filter(Boolean);
  const afterAccSet = new Set((returned.accessories ?? []).map((a) => a.trim()).filter(Boolean));
  const missingAccessories = beforeAcc.filter((a) => !afterAccSet.has(a));

  const hasIssues =
    newDamages.length > 0 ||
    missingAccessories.length > 0 ||
    (odoDelta !== null && odoDelta < 0);

  return {
    odometerDeltaKm: odoDelta,
    fuelDeltaPct: fuelDelta,
    preExistingDamages: [...beforeDamages],
    newDamages,
    missingAccessories,
    hasIssues,
  };
}
