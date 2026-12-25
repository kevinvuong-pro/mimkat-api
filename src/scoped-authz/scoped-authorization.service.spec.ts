import { ConfigService } from '@nestjs/config';
import { ForbiddenException } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { StorageService } from '@/storage/storage.service';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';
import { LivingStatus, MediaVisibility, GenealogyMemberRole } from '@/generated/prisma/client';

describe('ScopedAuthorizationService (5 Roles, Branch Scope, Living Person Privacy & IDOR)', () => {
  const mockPrisma = {
    branchAccess: { findMany: jest.fn() },
    personAccess: { findUnique: jest.fn() },
    branch: { findMany: jest.fn(), findFirst: jest.fn() },
    genealogy: { findMany: jest.fn(), findFirst: jest.fn() },
    userPerson: { findMany: jest.fn(), findUnique: jest.fn() },
    genealogyPerson: { findMany: jest.fn(), findFirst: jest.fn() },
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

  it('1. System Admin has ADMIN across all genealogies without Genealogy Admin consent', async () => {
    mockRbac.hasPermission.mockResolvedValue(true);
    expect(await service.getGenealogyAccessLevel('sysadmin', 'any-g')).toBe('ADMIN');
    await expect(
      service.assertPersonsInEditableScope('sysadmin', 'any-g', ['p1', 'p2']),
    ).resolves.toBeUndefined();
  });

  it('2. Genealogy Admin only manages their assigned genealogy and is denied on other PRIVATE genealogies', async () => {
    mockRbac.hasPermission.mockResolvedValue(false);
    mockPrisma.genealogy.findFirst.mockImplementation(({ where }: any) =>
      Promise.resolve({ id: where.id, createdById: 'other', visibility: 'PRIVATE' }),
    );
    mockPrisma.genealogyMember.findUnique.mockImplementation(({ where }: any) =>
      Promise.resolve(
        where.genealogyId_userId.genealogyId === 'g-own'
          ? { role: GenealogyMemberRole.GENEALOGY_ADMIN }
          : null,
      ),
    );
    mockPrisma.genealogyAccess.findUnique.mockResolvedValue(null);

    expect(await service.getGenealogyAccessLevel('g-admin', 'g-own')).toBe('ADMIN');
    await expect(service.assertGenealogyAccess('g-admin', 'g-foreign', 'VIEW')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('3. Branch Admin only gets PROPOSE at genealogy root and can ONLY edit within assigned branch (+ sub-branches)', async () => {
    mockRbac.hasPermission.mockResolvedValue(false);
    mockPrisma.genealogy.findFirst.mockResolvedValue({
      id: 'g1',
      createdById: 'owner',
      visibility: 'PRIVATE',
    });
    mockPrisma.genealogyMember.findUnique.mockResolvedValue({
      role: GenealogyMemberRole.BRANCH_ADMIN,
    });
    mockPrisma.genealogyAccess.findUnique.mockResolvedValue(null);

    // Genealogy-wide level MUST NOT be EDITOR!
    expect(await service.getGenealogyAccessLevel('b-admin', 'g1')).toBe('PROPOSE');
    await expect(service.assertGenealogyAccess('b-admin', 'g1', 'EDITOR')).rejects.toThrow(
      ForbiddenException,
    );

    // Branch hierarchy: b-assigned -> b-sub (allowed), b-other (forbidden)
    mockPrisma.branch.findMany.mockResolvedValue([
      { id: 'b-assigned', parentBranchId: null },
      { id: 'b-sub', parentBranchId: 'b-assigned' },
      { id: 'b-other', parentBranchId: null },
    ]);
    mockPrisma.branchAccess.findMany.mockResolvedValue([{ branchId: 'b-assigned' }]);

    const editable = await service.getEditableBranchIds('b-admin', 'g1', 'EDITOR');
    expect([...editable]).toEqual(expect.arrayContaining(['b-assigned', 'b-sub']));
    expect(editable.has('b-other')).toBe(false);

    // Editing person inside b-sub succeeds
    mockPrisma.genealogyPerson.findMany.mockResolvedValueOnce([
      { branchId: 'b-sub', personId: 'p-in-sub' },
    ]);
    await expect(
      service.assertPersonsInEditableScope('b-admin', 'g1', ['p-in-sub']),
    ).resolves.toBeUndefined();

    // Editing person inside b-other throws ForbiddenException
    mockPrisma.genealogyPerson.findMany.mockResolvedValueOnce([
      { branchId: 'b-other', personId: 'p-outside' },
    ]);
    await expect(
      service.assertPersonsInEditableScope('b-admin', 'g1', ['p-outside']),
    ).rejects.toThrow(ForbiddenException);
  });

  it('4. Member gets PROPOSE (can propose, cannot directly edit)', async () => {
    mockRbac.hasPermission.mockResolvedValue(false);
    mockPrisma.genealogy.findFirst.mockResolvedValue({
      id: 'g1',
      createdById: 'owner',
      visibility: 'PRIVATE',
    });
    mockPrisma.genealogyMember.findUnique.mockResolvedValue({
      role: GenealogyMemberRole.MEMBER,
    });
    mockPrisma.genealogyAccess.findUnique.mockResolvedValue(null);

    expect(await service.assertGenealogyAccess('member-1', 'g1', 'PROPOSE')).toBe('PROPOSE');
    await expect(service.assertGenealogyAccess('member-1', 'g1', 'EDITOR')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('5. Guest gets VIEW only on PUBLIC data, cannot view PRIVATE/BRANCH profiles, and living person details are masked', () => {
    expect(service.isProfileVisibleForAccessLevel(MediaVisibility.PUBLIC, 'VIEW')).toBe(true);
    expect(service.isProfileVisibleForAccessLevel(MediaVisibility.BRANCH, 'VIEW')).toBe(false);
    expect(service.isProfileVisibleForAccessLevel(MediaVisibility.PRIVATE, 'VIEW')).toBe(false);

    const alivePerson = {
      id: 'p1',
      birthDay: 12,
      birthMonth: 5,
      birthYear: 1990,
      occupation: 'Kỹ sư',
      birthPlace: 'Hà Nội',
      notes: 'Ghi chú nội bộ',
      fullName: 'Người Còn Sống',
      birthDateText: '12/05/1990',
      biography: 'Tiểu sử riêng tư',
      livingStatus: LivingStatus.ALIVE,
      historicalNotes: 'Chi tiết riêng',
    };

    const sanitizedForGuest = service.sanitizePersonForAccessLevel(alivePerson, 'VIEW', false);
    expect(sanitizedForGuest.birthYear).toBe(1990);
    expect(sanitizedForGuest.birthDay).toBeNull();
    expect(sanitizedForGuest.birthMonth).toBeNull();
    expect(sanitizedForGuest.biography).toBeNull();
    expect(sanitizedForGuest.occupation).toBeNull();
    expect(sanitizedForGuest.notes).toBeNull();

    // Member (PROPOSE+) retains access to permitted member profile details
    const forMember = service.sanitizePersonForAccessLevel(alivePerson, 'PROPOSE', false);
    expect(forMember.biography).toBe('Tiểu sử riêng tư');
  });

  it('6. Denies expired cross-genealogy access grant', async () => {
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

  it('7. Blocks cross-genealogy Branch IDOR in assertBranchOrGenealogyEditAccess', async () => {
    mockRbac.hasPermission.mockResolvedValue(false);
    mockPrisma.genealogy.findFirst.mockResolvedValue({
      id: 'g-target',
      createdById: 'other',
      visibility: 'PRIVATE',
    });
    mockPrisma.genealogyMember.findUnique.mockResolvedValue(null);
    mockPrisma.genealogyAccess.findUnique.mockResolvedValue(null);
    // Branch belongs to g-other, NOT g-target
    mockPrisma.branch.findFirst.mockResolvedValue({ genealogyId: 'g-other' });

    await expect(
      service.assertBranchOrGenealogyEditAccess('b-admin', 'g-target', 'branch-in-g-other'),
    ).rejects.toThrow(ForbiddenException);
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
