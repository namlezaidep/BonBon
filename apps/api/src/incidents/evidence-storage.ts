import {applyDecorators, BadRequestException, Injectable, NotFoundException, UseInterceptors} from '@nestjs/common';
import {FileInterceptor} from '@nestjs/platform-express';
import {ApiConsumes} from '@nestjs/swagger';
import type {Prisma} from '@prisma/client';
import {createHash, randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {FILE_LIMIT, type UploadedVehicleFile} from '../vehicles/vehicle-file';
import {carriesSecondFormat, detectEvidenceType, evidenceMimes, evidenceNameMatches, pdfIsPlain} from './evidence-rules';

/**
 * Where evidence bytes live. Business code only knows {backend, key}. To move to object storage:
 * add an implementation, extend the storage_backend CHECK, and resolve the reader by the stored backend.
 */
export const EVIDENCE_STORAGE = Symbol('EVIDENCE_STORAGE');
export interface EvidenceStorage {
  readonly backend: string;
  put(tx: Prisma.TransactionClient, content: Buffer): Promise<string>;
  get(tx: Prisma.TransactionClient, key: string): Promise<Uint8Array>;
}

@Injectable()
export class DatabaseEvidenceStorage implements EvidenceStorage {
  readonly backend = 'DATABASE';
  async put(tx: Prisma.TransactionClient, content: Buffer) {
    const key = randomUUID();
    await tx.evidenceBlob.create({data: {key, content: new Uint8Array(content)}});
    return key;
  }
  async get(tx: Prisma.TransactionClient, key: string) {
    const row = await tx.evidenceBlob.findUnique({where: {key}});
    if (!row) throw new NotFoundException();
    return row.content;
  }
}

/** One file, checked after authentication. preservePath keeps the raw client name so a path in it can be refused. */
export const EvidenceUpload = () => applyDecorators(
  ApiConsumes('multipart/form-data'),
  UseInterceptors(FileInterceptor('file', {preservePath: true, limits: {fileSize: FILE_LIMIT, files: 1, fields: 5, parts: 6, fieldSize: 1024}})),
);

/**
 * Detects the type from the bytes; the declared type and the file extension must agree but are never trusted alone.
 * Bytes are kept exactly as received (no re-encoding), so the stored hash is the hash of the original file.
 */
export async function inspectEvidenceFile(file: UploadedVehicleFile | undefined) {
  const content = file?.buffer;
  if (!content?.length || content.length > FILE_LIMIT) throw new BadRequestException();
  const type = detectEvidenceType(content);
  if (!type || file!.mimetype !== evidenceMimes[type] || !evidenceNameMatches(file!.originalname, type) || carriesSecondFormat(content, type)) {
    throw new BadRequestException();
  }
  if (type === 'pdf') {
    if (!pdfIsPlain(content)) throw new BadRequestException();
  } else {
    try {
      const image = sharp(content, {limitInputPixels: 40_000_000, failOn: 'warning'});
      const metadata = await image.metadata();
      if (metadata.format !== type || (metadata.pages ?? 1) !== 1) throw Error('Unsupported image');
      await image.stats(); // forces a full decode
    } catch {
      throw new BadRequestException();
    }
  }
  return {content, mimeType: evidenceMimes[type], sizeBytes: content.length, sha256: createHash('sha256').update(content).digest('hex')};
}
