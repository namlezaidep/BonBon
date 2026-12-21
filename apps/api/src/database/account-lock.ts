import type {Prisma} from '@prisma/client';

export async function lockAccount(tx:Prisma.TransactionClient,id:string) {
 await tx.$queryRaw`SELECT id FROM account WHERE id = ${id}::uuid FOR UPDATE`;
}
