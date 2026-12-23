import { ConfigService } from '@nestjs/config';
import { ForbiddenException } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { StorageService } from '@/storage/storage.service';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

describe('ScopedAuthorizationService (privacy & IDOR)', () => {
  const mockPrisma = {
    userPerson: { findUnique: jest.fn() },
    personAccess: { findUnique: jest.fn() },
    genealogyPerson: { findFirst: jest.fn() },
    genealogy: { findMany: jest.fn(), findFirst: jest.fn() },
    genealogyAccess: { findMany: jest.fn(), findUnique: jest.fn() },
    genealogyMember: { findMany: jest.fn(), findUnique: jest.fn() },
  };
  const mockRbac = { hasPermission: jest.fn() };
  let service: ScopedAuthorizationService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ScopedAuthorizationService(
      mockPrisma as unknown as PrismaService,
      mockRbac as unknown as RbacService,
    );
  });

  it('denies access to PRIVATE genealogy for non-member (private by default)', async () => {
    mockRbac.hasPermission.mockResolvedValue(false);
    mockPrisma.genealogy.findFirst.mockResolvedValue({
      id: 'g1',
      createdById: 'owner',
      visibility: 'PRIVATE',
    });
    mockPrisma.genealogyMember.findUnique.mockResolvedValue(null);
    mockPrisma.genealogyAccess.findUnique.mockResolvedValue(null);

    await expect(service.assertGenealogyAccess('stranger', 'g1', 'VIEW')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('denies expired cross-genealogy access grant', async () => {
    mockRbac.hasPermission.mockResolvedValue(false);
    mockPrisma.genealogy.findFirst.mockResolvedValue({
      id: 'g1',
      createdById: 'owner',
      visibility: 'PRIVATE',
    });
    mockPrisma.genealogyMember.findUnique.mockResolvedValue(null);
    mockPrisma.genealogyAccess.findUnique.mockResolvedValue({
      accessLevel: 'EDITOR',
      expiresAt: new Date(Date.now() - 60_000),
    });

    expect(await service.getGenealogyAccessLevel('guest', 'g1')).toBe('NONE');
  });

  it('grants VIEW to valid non-expired cross-genealogy access grant', async () => {
    mockRbac.hasPermission.mockResolvedValue(false);
    mockPrisma.genealogy.findFirst.mockResolvedValue({
      id: 'g1',
      createdById: 'owner',
      visibility: 'PRIVATE',
    });
    mockPrisma.genealogyMember.findUnique.mockResolvedValue(null);
    mockPrisma.genealogyAccess.findUnique.mockResolvedValue({
      accessLevel: 'VIEW',
      expiresAt: new Date(Date.now() + 60_000),
    });

    expect(await service.getGenealogyAccessLevel('relative', 'g1')).toBe('VIEW');
    await expect(service.assertGenealogyAccess('relative', 'g1', 'EDITOR')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('allows system-admin full access override', async () => {
    mockRbac.hasPermission.mockResolvedValue(true);
    expect(await service.getGenealogyAccessLevel('sysadmin', 'g1')).toBe('ADMIN');
  });
});

describe('StorageService signed media tokens', () => {
  const storage = new StorageService({
    get: (key: string) => {
      const map: Record<string, string> = {
        CLOUDINARY_API_KEY: 'key',
        CLOUDINARY_CLOUD_NAME: 'demo',
        STORAGE_PROVIDER: 'cloudinary',
        CLOUDINARY_API_SECRET: 'secret',
        MEDIA_SIGNING_SECRET: 'test-signing-secret',
      };
      return map[key];
    },
  } as unknown as ConfigService);

  it('verifies a valid signed token and rejects tampered token', () => {
    const { token } = storage.createSignedMediaToken('media-1', 'user-1', 120);
    expect(storage.verifySignedMediaToken(token)).toEqual({
      userId: 'user-1',
      mediaId: 'media-1',
    });
    expect(storage.verifySignedMediaToken(`${token}x`)).toBeNull();
    expect(storage.verifySignedMediaToken('invalid-token')).toBeNull();
  });
});
