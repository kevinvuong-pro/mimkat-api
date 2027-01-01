import {
  Logger,
  Optional,
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import * as path from 'node:path';
import { randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';

import type {
  CreateDocumentDto,
  UpdateDocumentDto,
  CreateDocumentCategoryDto,
  UpdateDocumentCategoryDto,
} from '@/documents/dto/document.dto';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { StorageService } from '@/storage/storage.service';
import { resolveUserAvatar } from '@/common/utils/avatar.util';
import { resolvePersonLinks } from '@/common/utils/person-links.util';
import { GenealogyAuthService } from '@/genealogies/genealogy-auth.service';
import { Prisma, AuditScope, DocumentAccessLevel } from '@/generated/prisma/client';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

export const ALLOWED_DOCUMENT_MIMES = new Map<string, string[]>([
  ['application/pdf', ['.pdf']],
  ['image/jpeg', ['.jpg', '.jpeg']],
  ['image/png', ['.png']],
  ['image/webp', ['.webp']],
  ['image/gif', ['.gif']],
  ['text/plain', ['.txt']],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', ['.docx']],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ['.xlsx']],
  ['application/msword', ['.doc']],
  ['application/vnd.ms-excel', ['.xls']],
]);

const MAX_CATEGORIES_PER_GENEALOGY = 200;

function startsWithBytes(buffer: Buffer, signature: number[], offset = 0): boolean {
  if (buffer.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (buffer[offset + i] !== signature[i]) return false;
  }
  return true;
}

function isCleanPlainText(buffer: Buffer): boolean {
  const sampleLength = Math.min(buffer.length, 8192);
  for (let i = 0; i < sampleLength; i++) {
    const byte = buffer[i];
    // Reject NUL and binary control characters outside TAB (0x09), LF (0x0A), CR (0x0D)
    if (byte === 0x00 || byte < 0x09 || (byte > 0x0d && byte < 0x20)) {
      return false;
    }
  }
  return true;
}

export function assertDocumentMagicBytes(buffer: Buffer, mimeType: string): void {
  let valid = false;

  switch (mimeType) {
    case 'application/pdf':
      // %PDF-
      valid = startsWithBytes(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d]);
      break;
    case 'image/jpeg':
      valid = startsWithBytes(buffer, [0xff, 0xd8, 0xff]);
      break;
    case 'image/png':
      valid = startsWithBytes(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      break;
    case 'image/gif':
      // GIF87a or GIF89a
      valid =
        startsWithBytes(buffer, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
        startsWithBytes(buffer, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
      break;
    case 'image/webp':
      // RIFF....WEBP
      valid =
        startsWithBytes(buffer, [0x52, 0x49, 0x46, 0x46], 0) &&
        startsWithBytes(buffer, [0x57, 0x45, 0x42, 0x50], 8);
      break;
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      // OOXML ZIP PK\x03\x04
      valid = startsWithBytes(buffer, [0x50, 0x4b, 0x03, 0x04]);
      break;
    case 'application/msword':
    case 'application/vnd.ms-excel':
      // Compound File Binary Format (OLE2): D0 CF 11 E0 A1 B1 1A E1
      valid = startsWithBytes(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
      break;
    case 'text/plain':
      valid = isCleanPlainText(buffer);
      break;
    default:
      valid = false;
  }

  if (!valid) {
    throw new BadRequestException('File binary signature does not match its declared MIME type');
  }
}

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly auditService: AuditService,
    private readonly genealogyAuth: GenealogyAuthService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private validateFile(file: Express.Multer.File): string {
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('File is required');
    }

    const allowedExtensions = ALLOWED_DOCUMENT_MIMES.get(file.mimetype);
    if (!allowedExtensions) {
      throw new BadRequestException(
        'Unsupported file type. Allowed: PDF, Word, Excel, TXT, JPG, PNG, WebP, GIF.',
      );
    }

    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ext || !allowedExtensions.includes(ext)) {
      throw new BadRequestException('File extension does not match its MIME type');
    }

    assertDocumentMagicBytes(file.buffer, file.mimetype);

    return ext;
  }

  private mapDocumentResponse<
    T extends {
      allPersons?: boolean;
      person?: null | { id: string; fullName: string };
      relatedPersons?: { person: { id: string; fullName: string } }[];
    },
  >(row: T) {
    const linked = (row.relatedPersons ?? []).map((item) => item.person);
    const persons = linked.length > 0 ? linked : row.person ? [row.person] : [];
    const { relatedPersons: _unused, ...rest } = row;
    return {
      ...rest,
      persons,
      allPersons: Boolean(row.allPersons),
    };
  }

  private async assertScopedReferences(
    tx: Prisma.TransactionClient,
    genealogyId: string,
    refs: {
      personIds?: string[];
      personId?: null | string;
      categoryId?: null | string;
      milestoneId?: null | string;
    },
  ): Promise<void> {
    if (refs.categoryId) {
      const cat = await tx.documentCategory.findFirst({
        select: { id: true },
        where: { genealogyId, deletedAt: null, id: refs.categoryId },
      });
      if (!cat) throw new NotFoundException('Document category not found in this genealogy');
    }

    const idsToVerify = refs.personIds?.length
      ? Array.from(new Set(refs.personIds))
      : refs.personId
        ? [refs.personId]
        : [];
    if (idsToVerify.length > 0) {
      const found = await tx.genealogyPerson.findMany({
        select: { id: true },
        where: { genealogyId, deletedAt: null, id: { in: idsToVerify } },
      });
      if (found.length !== idsToVerify.length) {
        throw new NotFoundException('One or more related persons not found in this genealogy');
      }
    }

    if (refs.milestoneId) {
      const milestone = await tx.milestone.findFirst({
        select: { id: true },
        where: { genealogyId, deletedAt: null, id: refs.milestoneId },
      });
      if (!milestone) throw new NotFoundException('Related milestone not found in this genealogy');
    }
  }

  private makeDeletedCategoryName(name: string, id: string): string {
    const suffix = `__deleted_${id.slice(0, 8)}_${Date.now()}`;
    return `${name.slice(0, Math.max(1, 120 - suffix.length))}${suffix}`;
  }

  // ---- Categories ----

  async listCategories(genealogyId: string, userId: string, includeArchived = false) {
    const membership = await this.genealogyAuth.requireMember(genealogyId, userId);
    const isAdmin = this.genealogyAuth.isAdminRole(membership.role);

    return this.prisma.documentCategory.findMany({
      take: MAX_CATEGORIES_PER_GENEALOGY,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      where: {
        genealogyId,
        deletedAt: null,
        ...(isAdmin && includeArchived ? {} : { isArchived: false }),
      },
      include: {
        _count: {
          select: {
            documents: {
              where: {
                deletedAt: null,
                ...(isAdmin ? {} : { accessLevel: DocumentAccessLevel.ALL_MEMBERS }),
              },
            },
          },
        },
      },
    });
  }

  async createCategory(genealogyId: string, actorId: string, dto: CreateDocumentCategoryDto) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.documentCategory.findUnique({
          where: { genealogyId_name: { genealogyId, name: dto.name } },
        });
        if (existing && !existing.deletedAt) {
          throw new ConflictException('Document category name already exists');
        }

        const category = existing
          ? await tx.documentCategory.update({
              where: { id: existing.id },
              data: {
                deletedAt: null,
                isArchived: false,
                sortOrder: dto.sortOrder ?? 0,
                description: dto.description ?? null,
              },
            })
          : await tx.documentCategory.create({
              data: {
                genealogyId,
                name: dto.name,
                createdById: actorId,
                sortOrder: dto.sortOrder ?? 0,
                description: dto.description ?? null,
              },
            });

        await this.auditService.log(
          {
            actorId,
            genealogyId,
            entityId: category.id,
            scope: AuditScope.GENEALOGY,
            entityType: 'DOCUMENT_CATEGORY',
            metadata: { name: category.name },
            action: 'DOCUMENT_CATEGORY_CREATED',
          },
          tx,
        );

        return category;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Document category name already exists');
      }
      throw error;
    }
  }

  async updateCategory(
    genealogyId: string,
    categoryId: string,
    actorId: string,
    dto: UpdateDocumentCategoryDto,
  ) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await tx.documentCategory.findFirst({
          where: { genealogyId, id: categoryId, deletedAt: null },
        });
        if (!current) throw new NotFoundException('Document category not found');

        if (dto.name && dto.name !== current.name) {
          const duplicate = await tx.documentCategory.findUnique({
            where: { genealogyId_name: { genealogyId, name: dto.name } },
          });
          if (duplicate && duplicate.id !== categoryId) {
            if (!duplicate.deletedAt) {
              throw new ConflictException('Document category name already exists');
            }
            // Free the soft-deleted row's unique name slot so rename never crashes with P2002
            await tx.documentCategory.update({
              where: { id: duplicate.id },
              data: { name: this.makeDeletedCategoryName(duplicate.name, duplicate.id) },
            });
          }
        }

        const updated = await tx.documentCategory.update({
          where: { id: categoryId },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
            ...(dto.isArchived !== undefined ? { isArchived: dto.isArchived } : {}),
          },
        });

        await this.auditService.log(
          {
            actorId,
            genealogyId,
            entityId: categoryId,
            scope: AuditScope.GENEALOGY,
            entityType: 'DOCUMENT_CATEGORY',
            metadata: { name: updated.name },
            action: 'DOCUMENT_CATEGORY_UPDATED',
          },
          tx,
        );

        return updated;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Document category name already exists');
      }
      throw error;
    }
  }

  async deleteCategory(genealogyId: string, categoryId: string, actorId: string) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.documentCategory.findFirst({
        where: { genealogyId, id: categoryId, deletedAt: null },
      });
      if (!current) throw new NotFoundException('Document category not found');

      await tx.document.updateMany({
        data: { categoryId: null },
        where: { categoryId, genealogyId },
      });

      await tx.documentCategory.update({
        where: { id: categoryId },
        data: {
          isArchived: true,
          deletedAt: new Date(),
          name: this.makeDeletedCategoryName(current.name, current.id),
        },
      });

      await this.auditService.log(
        {
          actorId,
          genealogyId,
          entityId: categoryId,
          scope: AuditScope.GENEALOGY,
          entityType: 'DOCUMENT_CATEGORY',
          metadata: { name: current.name },
          action: 'DOCUMENT_CATEGORY_DELETED',
        },
        tx,
      );

      return { deleted: true };
    });
  }

  // ---- Documents ----

  async listDocuments(
    genealogyId: string,
    userId: string,
    pagination: PaginationParams,
    filters?: {
      search?: string;
      personId?: string;
      categoryId?: string;
      milestoneId?: string;
    },
  ) {
    const membership = await this.genealogyAuth.requireMember(genealogyId, userId);
    const isAdmin = this.genealogyAuth.isAdminRole(membership.role);

    const query = filters?.search?.trim();
    const where: Prisma.DocumentWhereInput = {
      genealogyId,
      deletedAt: null,
      ...(isAdmin ? {} : { accessLevel: DocumentAccessLevel.ALL_MEMBERS }),
      ...(filters?.categoryId ? { categoryId: filters.categoryId } : {}),
      ...(filters?.personId
        ? {
            OR: [
              { personId: filters.personId },
              { allPersons: true },
              { relatedPersons: { some: { personId: filters.personId } } },
            ],
          }
        : {}),
      ...(filters?.milestoneId ? { milestoneId: filters.milestoneId } : {}),
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: 'insensitive' } },
              { description: { contains: query, mode: 'insensitive' } },
              { originalFileName: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.document.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        // NEVER expose storageKey to clients!
        select: {
          id: true,
          name: true,
          fileSize: true,
          mimeType: true,
          createdAt: true,
          updatedAt: true,
          allPersons: true,
          accessLevel: true,
          description: true,
          genealogyId: true,
          originalFileName: true,
          category: { select: { id: true, name: true } },
          milestone: { select: { id: true, title: true } },
          person: { select: { id: true, fullName: true } },
          uploadedBy: { select: { id: true, avatar: true, fullName: true, username: true } },
          relatedPersons: {
            where: { person: { deletedAt: null } },
            select: { person: { select: { id: true, fullName: true } } },
          },
        },
      }),
      this.prisma.document.count({ where }),
    ]);

    const items = rows.map((row) => ({
      ...this.mapDocumentResponse(row),
      uploadedBy: resolveUserAvatar(row.uploadedBy, this.config),
    }));

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async uploadDocument(
    genealogyId: string,
    actorId: string,
    file: Express.Multer.File,
    dto: CreateDocumentDto,
  ) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);
    const ext = this.validateFile(file);

    const links = resolvePersonLinks(dto) ?? {
      personIds: [],
      allPersons: false,
      primaryPersonId: null,
    };

    // Pre-verify scoped entities before uploading bytes to cloud storage
    await this.assertScopedReferences(this.prisma, genealogyId, {
      categoryId: dto.categoryId,
      personIds: links.personIds,
      milestoneId: dto.milestoneId,
    });

    const objectKey = `genealogies/${genealogyId}/documents/${randomUUID()}${ext}`;
    const storedKey = await this.storage.upload(file.buffer, objectKey, file.mimetype, {
      visibility: 'private',
      mimetype: file.mimetype,
    });

    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.assertScopedReferences(tx, genealogyId, {
          categoryId: dto.categoryId,
          personIds: links.personIds,
          milestoneId: dto.milestoneId,
        });

        const doc = await tx.document.create({
          select: {
            id: true,
            name: true,
            fileSize: true,
            mimeType: true,
            createdAt: true,
            allPersons: true,
            accessLevel: true,
            description: true,
            genealogyId: true,
            originalFileName: true,
            category: { select: { id: true, name: true } },
            milestone: { select: { id: true, title: true } },
            person: { select: { id: true, fullName: true } },
            relatedPersons: {
              where: { person: { deletedAt: null } },
              select: { person: { select: { id: true, fullName: true } } },
            },
          },
          data: {
            genealogyId,
            name: dto.name,
            fileSize: file.size,
            storageKey: storedKey,
            uploadedById: actorId,
            mimeType: file.mimetype,
            allPersons: links.allPersons,
            personId: links.primaryPersonId,
            categoryId: dto.categoryId ?? null,
            description: dto.description ?? null,
            milestoneId: dto.milestoneId ?? null,
            storageProvider: this.storage.getProviderType(),
            accessLevel: dto.accessLevel ?? DocumentAccessLevel.ALL_MEMBERS,
            originalFileName: path.basename(file.originalname || `document${ext}`),
            ...(links.personIds.length > 0
              ? {
                  relatedPersons: {
                    createMany: {
                      data: links.personIds.map((personId) => ({ personId })),
                    },
                  },
                }
              : {}),
          },
        });

        await this.auditService.log(
          {
            actorId,
            genealogyId,
            entityId: doc.id,
            entityType: 'DOCUMENT',
            action: 'DOCUMENT_UPLOADED',
            scope: AuditScope.GENEALOGY,
            metadata: {
              name: doc.name,
              fileSize: doc.fileSize,
              mimeType: doc.mimeType,
              accessLevel: doc.accessLevel,
            },
          },
          tx,
        );

        return this.mapDocumentResponse(doc);
      });
    } catch (error) {
      try {
        await this.storage.delete(storedKey, {
          visibility: 'private',
          mimetype: file.mimetype,
        });
      } catch (cleanupError) {
        this.logger.warn(
          `Failed to clean up uploaded document "${storedKey}" after DB error: ${
            cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
          }`,
        );
      }
      throw error;
    }
  }

  async updateDocument(
    genealogyId: string,
    documentId: string,
    actorId: string,
    dto: UpdateDocumentDto,
  ) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.document.findFirst({
        where: { genealogyId, id: documentId, deletedAt: null },
      });
      if (!current) throw new NotFoundException('Document not found');

      const links = resolvePersonLinks(dto);
      await this.assertScopedReferences(tx, genealogyId, {
        categoryId: dto.categoryId,
        personIds: links?.personIds,
        milestoneId: dto.milestoneId,
      });

      if (links) {
        await tx.documentPerson.deleteMany({
          where: { documentId, genealogyId },
        });
        if (links.personIds.length > 0) {
          await tx.documentPerson.createMany({
            data: links.personIds.map((personId) => ({
              personId,
              documentId,
              genealogyId,
            })),
          });
        }
      }

      const updated = await tx.document.update({
        where: { id: documentId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
          ...(links ? { allPersons: links.allPersons, personId: links.primaryPersonId } : {}),
          ...(dto.milestoneId !== undefined ? { milestoneId: dto.milestoneId } : {}),
          ...(dto.accessLevel !== undefined ? { accessLevel: dto.accessLevel } : {}),
        },
        select: {
          id: true,
          name: true,
          fileSize: true,
          mimeType: true,
          createdAt: true,
          updatedAt: true,
          allPersons: true,
          accessLevel: true,
          description: true,
          genealogyId: true,
          originalFileName: true,
          category: { select: { id: true, name: true } },
          milestone: { select: { id: true, title: true } },
          person: { select: { id: true, fullName: true } },
          relatedPersons: {
            where: { person: { deletedAt: null } },
            select: { person: { select: { id: true, fullName: true } } },
          },
        },
      });

      await this.auditService.log(
        {
          actorId,
          genealogyId,
          entityId: documentId,
          entityType: 'DOCUMENT',
          action: 'DOCUMENT_UPDATED',
          scope: AuditScope.GENEALOGY,
          metadata: {
            name: updated.name,
            accessLevel: updated.accessLevel,
            previousAccessLevel: current.accessLevel,
          },
        },
        tx,
      );

      return this.mapDocumentResponse(updated);
    });
  }

  async deleteDocument(genealogyId: string, documentId: string, actorId: string) {
    await this.genealogyAuth.requireAdmin(genealogyId, actorId);

    const current = await this.prisma.document.findFirst({
      where: { genealogyId, id: documentId, deletedAt: null },
    });
    if (!current) throw new NotFoundException('Document not found');

    await this.prisma.$transaction(async (tx) => {
      await tx.document.update({
        where: { id: documentId },
        data: { deletedAt: new Date() },
      });

      await this.auditService.log(
        {
          actorId,
          genealogyId,
          entityId: documentId,
          entityType: 'DOCUMENT',
          action: 'DOCUMENT_DELETED',
          scope: AuditScope.GENEALOGY,
          metadata: { name: current.name },
        },
        tx,
      );
    });

    return { deleted: true };
  }

  async downloadDocument(genealogyId: string, documentId: string, userId: string) {
    const membership = await this.genealogyAuth.requireMember(genealogyId, userId);
    const isAdmin = this.genealogyAuth.isAdminRole(membership.role);

    const doc = await this.prisma.document.findFirst({
      where: { genealogyId, id: documentId, deletedAt: null },
    });
    if (!doc) throw new NotFoundException('Document not found');

    if (doc.accessLevel === DocumentAccessLevel.ADMINS_ONLY && !isAdmin) {
      throw new ForbiddenException('Only genealogy admins can access this document');
    }

    const buffer = await this.storage.download(doc.storageKey, {
      visibility: 'private',
      mimetype: doc.mimeType,
    });
    return {
      buffer,
      mimeType: doc.mimeType,
      fileName: doc.originalFileName,
    };
  }
}
