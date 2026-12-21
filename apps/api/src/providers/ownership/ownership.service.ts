import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  assessVehicleIdentityMatch,
  normalizeEngineNumber,
  normalizePlate,
  normalizeVin,
  OWNERSHIP_DOCUMENT_KINDS,
  OWNERSHIP_RELATION_TYPES,
  type OwnershipDocumentKind,
  type OwnershipRelationType,
} from '@bonbon/shared';
import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger';
import {Transform} from 'class-transformer';
import {IsDateString, IsIn, IsOptional, IsString, IsUUID, Length} from 'class-validator';
import {randomUUID} from 'node:crypto';
import type {Prisma} from '@prisma/client';
import {AuditService} from '../../audit/audit.module';
import type {Actor} from '../../auth/access.guard';
import {PrismaService} from '../../database/prisma.module';
import {
  EvidenceMetadataDto,
  isUniqueViolation,
  lockBusiness,
  lockProvider,
  ProviderAccessService,
  trim,
} from '../provider-common';

export class SubmitOwnershipEvidenceDto extends EvidenceMetadataDto {
  @ApiProperty({format: 'uuid'})
  @IsUUID()
  providerId!: string;

  @ApiPropertyOptional({format: 'uuid', description: 'Optional canonical Vehicle ID once Prompt 05 is deployed'})
  @IsOptional()
  @IsUUID()
  vehicleRefId?: string;

  @ApiPropertyOptional({example: 'RLHFE1520NY000001'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(11, 20)
  vin?: string;

  @ApiPropertyOptional({example: 'L15Z1234567'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(5, 32)
  engineNo?: string;

  @ApiPropertyOptional({example: '51A-123.45'})
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Length(5, 20)
  plate?: string;

  @ApiProperty({example: 'Nguyễn Văn Chủ Xe'})
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  legalOwnerName!: string;

  @ApiProperty({enum: OWNERSHIP_RELATION_TYPES})
  @IsIn(OWNERSHIP_RELATION_TYPES)
  relationType!: OwnershipRelationType;

  @ApiProperty({enum: OWNERSHIP_DOCUMENT_KINDS})
  @IsIn(OWNERSHIP_DOCUMENT_KINDS)
  documentKind!: OwnershipDocumentKind;

  @ApiPropertyOptional({format: 'date-time'})
  @IsOptional()
  @IsDateString()
  validFrom?: string;

  @ApiPropertyOptional({format: 'date-time'})
  @IsOptional()
  @IsDateString()
  validUntil?: string;
}

export interface BranchTransferRequest {
  businessId: string;
  vehicleRefId: string;
  fromBranchId: string;
  toBranchId: string;
  reason: string;
  /** Must be resolved by Prompt 05 Vehicle/Booking module under DB lock before calling recordTransfer. */
  hasActiveCustomerCommitment: boolean;
}

export interface BranchTransferContract {
  authorizeTransfer(actor: Actor, businessId: string, fromBranchId: string, toBranchId: string): Promise<void>;
  recordTransfer(
    tx: Prisma.TransactionClient,
    actor: Actor,
    request: BranchTransferRequest,
    correlationId: string,
  ): Promise<{id: string; businessId: string; vehicleRefId: string; fromBranchId: string; toBranchId: string; transferredAt: Date}>;
}

@Injectable()
export class OwnershipService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    private readonly access: ProviderAccessService,
  ) {}

  async submitEvidence(actor: Actor, body: SubmitOwnershipEvidenceDto, correlationId: string) {
    let normalizedVin: string | null = null;
    let normalizedEngineNo: string | null = null;
    let normalizedPlate: string | null = null;
    try {
      if (body.vin) normalizedVin = normalizeVin(body.vin);
      if (body.engineNo) normalizedEngineNo = normalizeEngineNumber(body.engineNo);
      if (body.plate) normalizedPlate = normalizePlate(body.plate);
    } catch {
      throw new BadRequestException();
    }
    if (!normalizedVin && !normalizedEngineNo && !normalizedPlate) {
      throw new BadRequestException();
    }

    const validFrom = body.validFrom ? new Date(body.validFrom) : null;
    const validUntil = body.validUntil ? new Date(body.validUntil) : null;
    if (validFrom && validUntil && validUntil <= validFrom) {
      throw new BadRequestException();
    }

    try {
      return await this.db.$transaction(async (tx) => {
        await lockProvider(tx, body.providerId);
        const provider = await tx.provider.findUnique({
          where: {id: body.providerId},
          include: {business: {select: {id: true}}, c2cHost: {select: {accountId: true}}},
        });
        if (!provider) throw new NotFoundException();

        if (provider.type === 'C2C') {
          if (provider.c2cHost?.accountId !== actor.accountId) throw new ForbiddenException();
        } else if (provider.business) {
          await this.access.requireBusinessCapability(actor.accountId, provider.business.id, 'vehicle:update_existing', {
            requireVerified: false,
            allowAnyActiveBranch: true,
            client: tx,
          });
        } else {
          throw new ForbiddenException();
        }

        // Check existing active operator relationships using B1.18 policy (never plate alone).
        const candidateMatches = await tx.vehicleOperatorRelationship.findMany({
          where: {
            status: 'ACTIVE',
            endedAt: null,
            OR: [
              ...(normalizedVin ? [{normalizedVin}] : []),
              ...(normalizedEngineNo ? [{normalizedEngineNo}] : []),
              ...(normalizedPlate ? [{normalizedPlate}] : []),
            ],
          },
          select: {id: true, providerId: true, normalizedVin: true, normalizedEngineNo: true, normalizedPlate: true},
        });

        let matchAdvisory: string = 'NO_MATCH';
        for (const existing of candidateMatches) {
          const outcome = assessVehicleIdentityMatch(
            {vin: normalizedVin, engineNo: normalizedEngineNo, plate: normalizedPlate},
            {vin: existing.normalizedVin, engineNo: existing.normalizedEngineNo, plate: existing.normalizedPlate},
          );
          if (outcome === 'EXACT_VIN_MATCH' && existing.providerId !== body.providerId) {
            throw new ConflictException();
          }
          if (outcome !== 'NO_MATCH' && matchAdvisory === 'NO_MATCH') {
            matchAdvisory = outcome;
          }
        }

        const id = randomUUID();
        const created = await tx.vehicleOwnershipEvidence.create({
          data: {
            id,
            providerId: body.providerId,
            vehicleRefId: body.vehicleRefId ?? null,
            normalizedVin,
            normalizedEngineNo,
            normalizedPlate,
            legalOwnerName: body.legalOwnerName,
            operatorType: provider.type,
            relationType: body.relationType,
            documentKind: body.documentKind,
            storageKey: body.storageKey,
            sha256: body.sha256,
            mimeType: body.mimeType,
            sizeBytes: body.sizeBytes,
            validFrom,
            validUntil,
            verificationStatus: 'PENDING',
            submittedBy: actor.accountId,
          },
          select: {
            id: true,
            providerId: true,
            vehicleRefId: true,
            normalizedVin: true,
            normalizedEngineNo: true,
            normalizedPlate: true,
            legalOwnerName: true,
            operatorType: true,
            relationType: true,
            documentKind: true,
            validFrom: true,
            validUntil: true,
            verificationStatus: true,
            createdAt: true,
          },
        });

        await this.audit.record(tx, {
          actorId: actor.accountId,
          correlationId,
          resourceType: 'vehicle_ownership_evidence',
          resourceId: id,
          action: 'OWNERSHIP_EVIDENCE_SUBMITTED',
          detail: {
            providerId: body.providerId,
            operatorType: provider.type,
            relationType: body.relationType,
            documentKind: body.documentKind,
            hasVin: Boolean(normalizedVin),
            hasEngineNo: Boolean(normalizedEngineNo),
            hasPlate: Boolean(normalizedPlate),
            matchAdvisory,
          },
        });

        return {...created, matchAdvisory};
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  async listByProvider(actor: Actor, providerId: string) {
    const provider = await this.db.provider.findUnique({
      where: {id: providerId},
      include: {business: {select: {id: true}}, c2cHost: {select: {accountId: true}}},
    });
    if (!provider) throw new NotFoundException();

    if (provider.type === 'C2C') {
      if (provider.c2cHost?.accountId !== actor.accountId) throw new ForbiddenException();
    } else if (provider.business) {
      await this.access.requireBusinessMember(actor.accountId, provider.business.id, {requireVerified: false});
    } else {
      throw new ForbiddenException();
    }

    return this.db.vehicleOwnershipEvidence.findMany({
      where: {providerId},
      orderBy: {createdAt: 'desc'},
      select: {
        id: true,
        providerId: true,
        vehicleRefId: true,
        normalizedVin: true,
        normalizedEngineNo: true,
        normalizedPlate: true,
        legalOwnerName: true,
        operatorType: true,
        relationType: true,
        documentKind: true,
        validFrom: true,
        validUntil: true,
        verificationStatus: true,
        decisionReason: true,
        decidedAt: true,
        createdAt: true,
      },
    });
  }
}

@Injectable()
export class BranchTransferContractService implements BranchTransferContract {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    private readonly access: ProviderAccessService,
  ) {}

  async authorizeTransfer(actor: Actor, businessId: string, fromBranchId: string, toBranchId: string): Promise<void> {
    if (fromBranchId === toBranchId) throw new BadRequestException();

    const ctx = await this.access.requireBusinessMember(actor.accountId, businessId, {requireVerified: true});
    if (!ctx.employee.isOwner) {
      // Per B1.13: MANAGER must hold vehicle:transfer_branch at BOTH source and destination branches.
      await this.access.requireBusinessCapability(actor.accountId, businessId, 'vehicle:transfer_branch', {
        branchId: fromBranchId,
        requireVerified: true,
      });
      await this.access.requireBusinessCapability(actor.accountId, businessId, 'vehicle:transfer_branch', {
        branchId: toBranchId,
        requireVerified: true,
      });
    }
  }

  async recordTransfer(
    tx: Prisma.TransactionClient,
    actor: Actor,
    request: BranchTransferRequest,
    correlationId: string,
  ) {
    if (request.fromBranchId === request.toBranchId) throw new BadRequestException();
    if (request.hasActiveCustomerCommitment) throw new ConflictException();

    await lockBusiness(tx, request.businessId);
    const ctx = await this.access.requireBusinessMember(actor.accountId, request.businessId, {
      requireVerified: true,
      client: tx,
    });
    if (!ctx.employee.isOwner) {
      await this.access.requireBusinessCapability(actor.accountId, request.businessId, 'vehicle:transfer_branch', {
        branchId: request.fromBranchId,
        requireVerified: true,
        client: tx,
      });
      await this.access.requireBusinessCapability(actor.accountId, request.businessId, 'vehicle:transfer_branch', {
        branchId: request.toBranchId,
        requireVerified: true,
        client: tx,
      });
    }

    const branches = await tx.businessBranch.findMany({
      where: {id: {in: [request.fromBranchId, request.toBranchId]}, businessId: request.businessId, status: 'ACTIVE'},
      select: {id: true},
    });
    if (branches.length !== 2) throw new BadRequestException();

    const id = randomUUID();
    const record = await tx.branchTransferHistory.create({
      data: {
        id,
        businessId: request.businessId,
        vehicleRefId: request.vehicleRefId,
        fromBranchId: request.fromBranchId,
        toBranchId: request.toBranchId,
        performedBy: actor.accountId,
        reason: request.reason.trim(),
      },
    });

    await this.audit.record(tx, {
      actorId: actor.accountId,
      correlationId,
      resourceType: 'branch_transfer_history',
      resourceId: id,
      action: 'VEHICLE_BRANCH_TRANSFERRED',
      detail: {
        businessId: request.businessId,
        vehicleRefId: request.vehicleRefId,
        fromBranchId: request.fromBranchId,
        toBranchId: request.toBranchId,
        reason: request.reason.trim(),
      },
    });

    return {
      id: record.id,
      businessId: record.businessId,
      vehicleRefId: record.vehicleRefId,
      fromBranchId: record.fromBranchId,
      toBranchId: record.toBranchId,
      transferredAt: record.transferredAt,
    };
  }
}
