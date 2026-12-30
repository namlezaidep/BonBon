export interface LedgerLineInput {
  accountCode: string;
  direction: 'DEBIT' | 'CREDIT';
  amount: bigint | string;
  memo?: string;
}

export function assertBalancedLedgerEntries(entries: readonly LedgerLineInput[]): {
  debitTotal: bigint;
  creditTotal: bigint;
} {
  if (entries.length < 2) {
    throw new Error('LEDGER_MIN_TWO_ENTRIES');
  }
  let debitTotal = 0n;
  let creditTotal = 0n;
  for (const entry of entries) {
    const amount = typeof entry.amount === 'bigint' ? entry.amount : BigInt(entry.amount);
    if (amount <= 0n) throw new Error('LEDGER_AMOUNT_MUST_BE_POSITIVE');
    if (entry.direction === 'DEBIT') debitTotal += amount;
    else creditTotal += amount;
  }
  if (debitTotal !== creditTotal) {
    throw new Error(`LEDGER_UNBALANCED:${debitTotal}!==${creditTotal}`);
  }
  return {debitTotal, creditTotal};
}
