import { NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';

import { DocumentAccessLevel } from '@/generated/prisma/client';
import { DocumentsService, assertDocumentMagicBytes } from '@/documents/documents.service';

describe('DocumentsService', () => {
  it('validates real file magic bytes and rejects spoofed MIME payloads', () => {
    const validPdf = Buffer.from('%PDF-1.7\n1 0 obj\n', 'utf8');
    expect(() => assertDocumentMagicBytes(validPdf, 'application/pdf')).not.toThrow();

    const spoofedHtmlAsPdf = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');
    expect(() => assertDocumentMagicBytes(spoofedHtmlAsPdf, 'application/pdf')).toThrow(
      BadRequestException,
    );

    const binaryAsTxt = Buffer.from([0x00, 0xff, 0x10, 0x02]);
    expect(() => assertDocumentMagicBytes(binaryAsTxt, 'text/plain')).toThrow(BadRequestException);
  });

  it('blocks cross-genealogy categoryId in updateDocument (IDOR prevention)', async () => {
    const tx = {
      documentCategory: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      document: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'doc-1',
          genealogyId: 'gen-A',
          accessLevel: DocumentAccessLevel.ALL_MEMBERS,
        }),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };

    const service = new DocumentsService(
      prisma as never,
      {} as never,
      { log: jest.fn() } as never,
      auth as never,
    );

    await expect(
      service.updateDocument('gen-A', 'doc-1', 'admin-A', {
        categoryId: 'cat-from-gen-B',
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('prevents non-admin members from downloading ADMINS_ONLY documents', async () => {
    const prisma = {
      document: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'doc-secret',
          genealogyId: 'gen-A',
          mimeType: 'application/pdf',
          originalFileName: 'secret.pdf',
          accessLevel: DocumentAccessLevel.ADMINS_ONLY,
          storageKey: 'genealogies/gen-A/documents/secret.pdf',
        }),
      },
    };
    const auth = {
      isAdminRole: jest.fn().mockReturnValue(false),
      requireMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }),
    };

    const service = new DocumentsService(
      prisma as never,
      { download: jest.fn() } as never,
      {} as never,
      auth as never,
    );

    await expect(service.downloadDocument('gen-A', 'doc-secret', 'member-1')).rejects.toThrow(
      ForbiddenException,
    );
  });
});
