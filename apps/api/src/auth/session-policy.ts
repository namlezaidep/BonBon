import type {Prisma} from '@prisma/client';

export function activeSessionWindow(now:Date):Prisma.SessionWhereInput {
 return {revokedAt:null,expiresAt:{gt:now},OR:[{idleExpiresAt:null},{idleExpiresAt:{gt:now}}]};
}
