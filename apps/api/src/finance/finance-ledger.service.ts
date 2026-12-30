import {Injectable} from '@nestjs/common';
import type {Prisma} from '@prisma/client';
import {randomBytes, randomUUID} from 'node:crypto';
import {PrismaService} from '../database/prisma.module';
import {assertBalancedLedgerEntries, type LedgerLineInput} from './ledger-balance';

@Injectable()
export class FinanceLedgerService {
  constructor(private readonly db: PrismaService) {}

  async postTransaction(
    tx: Prisma.TransactionClient,
    input: {
      idempotencyKey: string;
      sourceType: string;
      sourceId: string;
      bookingId?: string;
      description: string;
      actorId?: string;
      correlationId: string;
      entries: LedgerLineInput[];
    },
  ) {
    const existing = await tx.financeLedgerTransaction.findUnique({
      where: {idempotencyKey: input.idempotencyKey},
      include: {entries: true},
    });
    if (existing) return existing;

    assertBalancedLedgerEntries(input.entries);
    const txnId = randomUUID();
    return tx.financeLedgerTransaction.create({
      data: {
        id: txnId,
        idempotencyKey: input.idempotencyKey,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        bookingId: input.bookingId ?? null,
        description: input.description,
        actorId: input.actorId ?? null,
        correlationId: input.correlationId,
        entries: {
          create: input.entries.map((entry) => ({
            id: randomUUID(),
            accountCode: entry.accountCode,
            direction: entry.direction,
            amount: (typeof entry.amount === 'bigint' ? entry.amount : BigInt(entry.amount)).toString(),
            currency: 'VND',
            memo: entry.memo ?? null,
          })),
        },
      },
      include: {entries: true},
    });
  }

  async accountBalances() {
    const accounts = await this.db.financeLedgerAccount.findMany({orderBy: {code: 'asc'}});
    const rows = await this.db.$queryRaw<
      {accountCode: string; debitTotal: string; creditTotal: string}[]
    >`
      SELECT
        account_code AS "accountCode",
        COALESCE(sum(amount) FILTER (WHERE direction = 'DEBIT'), 0)::text AS "debitTotal",
        COALESCE(sum(amount) FILTER (WHERE direction = 'CREDIT'), 0)::text AS "creditTotal"
      FROM finance_ledger_entry
      GROUP BY account_code
    `;
    const map = new Map(rows.map((r) => [r.accountCode, r]));
    return accounts.map((acc) => {
      const agg = map.get(acc.code);
      const debit = BigInt(agg?.debitTotal ?? '0');
      const credit = BigInt(agg?.creditTotal ?? '0');
      const balance = ['ASSET', 'EXPENSE', 'CONTRA_REVENUE'].includes(acc.category)
        ? debit - credit
        : credit - debit;
      return {
        code: acc.code,
        name: acc.name,
        category: acc.category,
        debitTotal: debit.toString(),
        creditTotal: credit.toString(),
        balance: balance.toString(),
      };
    });
  }

  async listTransactions(bookingId?: string, limit = 30) {
    const txns = await this.db.financeLedgerTransaction.findMany({
      where: bookingId ? {bookingId} : {},
      orderBy: [{postedAt: 'desc'}, {id: 'desc'}],
      take: Math.min(limit, 50),
      include: {entries: true},
    });
    return {
      accounts: await this.accountBalances(),
      transactions: txns.map((t) => ({
        id: t.id,
        idempotencyKey: t.idempotencyKey,
        sourceType: t.sourceType,
        sourceId: t.sourceId,
        bookingId: t.bookingId,
        description: t.description,
        actorId: t.actorId,
        correlationId: t.correlationId,
        postedAt: t.postedAt,
        entries: t.entries.map((e) => ({
          id: e.id,
          accountCode: e.accountCode,
          direction: e.direction,
          amount: e.amount.toString(),
          currency: e.currency,
          memo: e.memo,
        })),
      })),
    };
  }

  async importReconciliationBatch(
    actorId: string,
    input: {
      kind: 'PAYMENT' | 'REFUND' | 'PLATFORM_FEE' | 'PAYOUT' | 'BANK_TRANSFER';
      notes?: string;
      items: {referenceCode: string; externalAmount: string; evidenceRef?: string; note?: string}[];
    },
  ) {
    const batchId = randomUUID();
    const batchCode = 'REC-' + randomBytes(5).toString('hex').toUpperCase();

    return this.db.$transaction(async (tx) => {
      let matched = 0;
      let mismatched = 0;
      const computedItems: {
        id: string;
        referenceCode: string;
        bonbonAmount: string | null;
        externalAmount: string;
        diffAmount: string | null;
        status: string;
        evidenceRef: string | null;
        note: string | null;
      }[] = [];

      for (const row of input.items) {
        let bonbonAmount: bigint | null = null;
        if (input.kind === 'PAYMENT') {
          const p = await tx.payment.findUnique({where: {paymentCode: row.referenceCode}});
          if (p) bonbonAmount = BigInt(p.paidAmount.toString());
        } else if (input.kind === 'REFUND') {
          const r = await tx.refund.findUnique({where: {refundCode: row.referenceCode}});
          if (r) bonbonAmount = BigInt(r.amount.toString());
        } else if (input.kind === 'PAYOUT' || input.kind === 'BANK_TRANSFER') {
          const po = await tx.providerPayout.findUnique({where: {payoutCode: row.referenceCode}});
          if (po) bonbonAmount = BigInt(po.netAmount.toString());
        }

        const ext = BigInt(row.externalAmount);
        let status: string;
        let diff: bigint | null = null;
        if (bonbonAmount === null) {
          status = 'MISSING_INTERNAL';
          mismatched++;
        } else {
          diff = bonbonAmount - ext;
          if (diff === 0n) {
            status = 'MATCHED';
            matched++;
          } else {
            status = 'MISMATCH';
            mismatched++;
          }
        }
        computedItems.push({
          id: randomUUID(),
          referenceCode: row.referenceCode,
          bonbonAmount: bonbonAmount?.toString() ?? null,
          externalAmount: ext.toString(),
          diffAmount: diff?.toString() ?? null,
          status,
          evidenceRef: row.evidenceRef ?? null,
          note: row.note ?? null,
        });
      }

      return tx.financeReconciliation.create({
        data: {
          id: batchId,
          batchCode,
          kind: input.kind,
          status: mismatched > 0 ? 'HAS_MISMATCH' : 'COMPLETED',
          totalItems: computedItems.length,
          matchedItems: matched,
          mismatchedItems: mismatched,
          importedBy: actorId,
          notes: input.notes ?? null,
          completedAt: mismatched === 0 ? new Date() : null,
          items: {create: computedItems},
        },
        include: {items: true},
      });
    });
  }

  async listReconciliations() {
    const batches = await this.db.financeReconciliation.findMany({
      orderBy: {createdAt: 'desc'},
      take: 30,
      include: {items: true},
    });
    return {
      items: batches.map((b) => ({
        ...b,
        items: b.items.map((i) => ({
          ...i,
          bonbonAmount: i.bonbonAmount?.toString() ?? null,
          externalAmount: i.externalAmount?.toString() ?? null,
          diffAmount: i.diffAmount?.toString() ?? null,
        })),
      })),
    };
  }
}
