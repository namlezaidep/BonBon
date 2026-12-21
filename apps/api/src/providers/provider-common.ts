import {ForbiddenException, Injectable, NotFoundException} from '@nestjs/common';
import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {Transform} from 'class-transformer';
import {IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min} from 'class-validator';
import {createHash, randomBytes} from 'node:crypto';
import type {Prisma} from '@prisma/client';
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  type AllowedEvidenceMimeType,
  type BusinessCapability,
  type BusinessPosition,
  canPositionPerform,
  MAX_EVIDENCE_SIZE_BYTES,
} from '@bonbon/shared';
import {PrismaService} from '../database/prisma.module';

export const trim = ({value}: {value: unknown}) => (typeof value === 'string' ? value.trim() : value);

export function hashOpaqueToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function generateInvitationToken(): string {
  return randomBytes(32).toString('hex');
}

export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as {code?: string; cause?: {code?: string}};
  return record.code === 'P2002' || record.code === '23505' || record.cause?.code === '23505';
}

export function maskContact(kind: string, value: string): string {
  if (kind === 'PHONE') return value.length >= 4 ? '***' + value.slice(-4) : '***';
  const at = value.lastIndexOf('@');
  return at > 0 ? value.slice(0, 1) + '***' + value.slice(at) : '***';
}

export async function lockBusiness(tx: Prisma.TransactionClient, businessId: string) {
  await tx.$queryRaw`SELECT id FROM business WHERE id = ${businessId}::uuid FOR UPDATE`;
}

export async function lockHost(tx: Prisma.TransactionClient, hostId: string) {
  await tx.$queryRaw`SELECT id FROM c2c_host WHERE id = ${hostId}::uuid FOR UPDATE`;
}

export async function lockProvider(tx: Prisma.TransactionClient, providerId: string) {
  await tx.$queryRaw`SELECT id FROM provider WHERE id = ${providerId}::uuid FOR UPDATE`;
}

export class EvidenceMetadataDto {
  @ApiProperty({example: 'Giấy đăng ký xe (bản giả lập)'})
  @Transform(trim)
  @IsString()
  @Length(2, 160)
  displayLabel!: string;

  @ApiProperty({example: 'synthetic/host/2026/sample-doc-001.pdf', description: 'Private storage object key — no raw file content or URLs'})
  @Transform(trim)
  @IsString()
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9/_.-]{7,200}$/)
  storageKey!: string;

  @ApiProperty({example: 'a'.repeat(64), description: 'SHA-256 hex digest of the private document'})
  @Transform(({value}) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  sha256!: string;

  @ApiProperty({enum: ALLOWED_EVIDENCE_MIME_TYPES})
  @IsIn(ALLOWED_EVIDENCE_MIME_TYPES)
  mimeType!: AllowedEvidenceMimeType;

  @ApiProperty({minimum: 1, maximum: MAX_EVIDENCE_SIZE_BYTES})
  @IsInt()
  @Min(1)
  @Max(MAX_EVIDENCE_SIZE_BYTES)
  sizeBytes!: number;
}

export class ReviewDecisionDto {
  @ApiProperty({example: 'Hồ sơ hợp lệ sau khi đối chiếu thông tin', minLength: 5, maxLength: 500})
  @Transform(trim)
  @IsString()
  @Length(5, 500)
  reason!: string;
}

export class OptionalReviewReasonDto {
  @ApiPropertyOptional({example: 'Đã duyệt sau khi kiểm tra tài liệu'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(3, 500)
  reason?: string;
}

export type ResolvedBusinessContext = {
  business: {
    id: string;
    providerId: string;
    legalName: string;
    taxCode: string;
    registrationStatus: string;
    verificationStatus: string;
    createdByAccountId: string;
  };
  employee: {
    id: string;
    accountId: string;
    status: string;
    isOwner: boolean;
  };
  assignments: {
    id: string;
    branchId: string;
    position: BusinessPosition;
  }[];
};

@Injectable()
export class ProviderAccessService {
  constructor(private readonly db: PrismaService) {}

  async resolveBusinessContext(
    accountId: string,
    businessId: string,
    client: Prisma.TransactionClient | PrismaService = this.db,
    now = new Date(),
  ): Promise<ResolvedBusinessContext | null> {
    const business = await client.business.findUnique({
      where: {id: businessId},
      select: {
        id: true,
        providerId: true,
        legalName: true,
        taxCode: true,
        registrationStatus: true,
        verificationStatus: true,
        createdByAccountId: true,
      },
    });
    if (!business) throw new NotFoundException();

    const employee = await client.businessEmployee.findFirst({
      where: {
        businessId,
        accountId,
        status: 'ACTIVE',
        revokedAt: null,
        account: {status: 'ACTIVE'},
      },
      select: {
        id: true,
        accountId: true,
        status: true,
        isOwner: true,
        assignments: {
          where: {
            businessId,
            status: 'ACTIVE',
            revokedAt: null,
            effectiveAt: {lte: now},
            OR: [{expiresAt: null}, {expiresAt: {gt: now}}],
          },
          select: {
            id: true,
            branchId: true,
            position: true,
          },
        },
      },
    });
    if (!employee) return null;

    return {
      business,
      employee: {
        id: employee.id,
        accountId: employee.accountId,
        status: employee.status,
        isOwner: employee.isOwner,
      },
      assignments: employee.assignments.map((a) => ({
        id: a.id,
        branchId: a.branchId,
        position: a.position as BusinessPosition,
      })),
    };
  }

  async requireBusinessMember(
    accountId: string,
    businessId: string,
    options?: {requireVerified?: boolean; client?: Prisma.TransactionClient | PrismaService},
  ): Promise<ResolvedBusinessContext> {
    const ctx = await this.resolveBusinessContext(accountId, businessId, options?.client);
    if (!ctx) throw new ForbiddenException();
    if (options?.requireVerified && ctx.business.verificationStatus !== 'APPROVED') {
      throw new ForbiddenException();
    }
    return ctx;
  }

  async requireBusinessCapability(
    accountId: string,
    businessId: string,
    capability: BusinessCapability,
    options?: {
      branchId?: string;
      requireVerified?: boolean;
      allowAnyActiveBranch?: boolean;
      client?: Prisma.TransactionClient | PrismaService;
    },
  ): Promise<ResolvedBusinessContext> {
    const ctx = await this.requireBusinessMember(accountId, businessId, {
      requireVerified: options?.requireVerified ?? true,
      client: options?.client,
    });

    if (ctx.employee.isOwner && canPositionPerform('OWNER', capability)) {
      return ctx;
    }

    if (options?.branchId) {
      const hasAtBranch = ctx.assignments.some(
        (assignment) => assignment.branchId === options.branchId && canPositionPerform(assignment.position, capability),
      );
      if (!hasAtBranch) throw new ForbiddenException();
      return ctx;
    }

    if (options?.allowAnyActiveBranch) {
      const hasAny = ctx.assignments.some((assignment) => canPositionPerform(assignment.position, capability));
      if (!hasAny) throw new ForbiddenException();
      return ctx;
    }

    throw new ForbiddenException();
  }

  positionsAtBranch(ctx: ResolvedBusinessContext, branchId: string): BusinessPosition[] {
    const set = new Set<BusinessPosition>();
    if (ctx.employee.isOwner) set.add('OWNER');
    for (const a of ctx.assignments) {
      if (a.branchId === branchId) set.add(a.position);
    }
    return [...set];
  }
}
