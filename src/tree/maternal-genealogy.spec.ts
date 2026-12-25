import { ForbiddenException } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { TreeService } from '@/tree/tree.service';
import { PrismaService } from '@/prisma/prisma.service';
import { Gender, ParentChildType, GenealogyVisibility } from '@/generated/prisma/client';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

/**
 * Mandatory Section 17.3 Maternal Genealogy Test Suite:
 * Father X has two wives:
 * - Wife Y (natal clan: Genealogy Họ Y) -> child Y1
 * - Wife Z (natal clan: Genealogy Họ Z) -> children Z1 and Z2
 * Also tests multi-generation (Paternal Grandfather G has wives GY [true grandmother of X] and GZ [other wife of G])
 * and strict separation between navigation lineage vs target genealogy access rights.
 */
describe('Maternal Genealogy Navigation & Per-Mother Access Control (Section 7 & 17.3)', () => {
  const IDS = {
    // Source patrilineal clan (Họ Ông X)
    gX: '20000000-0000-4000-8000-000000000100',
    // Natal clan of Wife Y
    gY: '20000000-0000-4000-8000-000000000200',
    // Natal clan of Wife Z
    gZ: '20000000-0000-4000-8000-000000000300',
    mXY: '40000000-0000-4000-8000-000000000111',
    mXZ: '40000000-0000-4000-8000-000000000112',

    wifeY: '30000000-0000-4000-8000-000000000111',
    wifeZ: '30000000-0000-4000-8000-000000000112',
    childY1: '30000000-0000-4000-8000-000000000121',
    childZ1: '30000000-0000-4000-8000-000000000122',
    childZ2: '30000000-0000-4000-8000-000000000123',
    fatherX: '30000000-0000-4000-8000-000000000110',
    // Marriages
    mGrandTrue: '40000000-0000-4000-8000-000000000101',
    // Persons
    grandfather: '30000000-0000-4000-8000-000000000101',
    grandmaTrue: '30000000-0000-4000-8000-000000000102',

    // Natal clan of Paternal Grandmother GY (true mother of X)
    gGrandmaTrue: '20000000-0000-4000-8000-000000000400',
    mGrandCoWife: '40000000-0000-4000-8000-000000000102',
    grandmaCoWife: '30000000-0000-4000-8000-000000000103',
    // Natal clan of Grandfather's 2nd wife GZ (co-wife, NOT mother of X)
    gGrandmaCoWife: '20000000-0000-4000-8000-000000000500',
  };

  function createFixture(options?: { gYPrivateWithoutGrant?: boolean }) {
    const genealogies = [
      {
        id: IDS.gX,
        slug: 'ho-x',
        surname: 'Nguyễn',
        createdById: 'owner',
        name: 'Gia phả họ X',
        visibility: GenealogyVisibility.PRIVATE,
      },
      {
        id: IDS.gY,
        slug: 'ho-y',
        surname: 'Trần',
        createdById: 'owner-y',
        name: 'Gia phả họ bà Y',
        // Note: PUBLIC here proves even PUBLIC visibility on co-wife's genealogy does NOT allow wrong-mother navigation!
        visibility: options?.gYPrivateWithoutGrant
          ? GenealogyVisibility.PRIVATE
          : GenealogyVisibility.PUBLIC,
      },
      {
        id: IDS.gZ,
        slug: 'ho-z',
        surname: 'Lê',
        createdById: 'owner-z',
        name: 'Gia phả họ bà Z',
        visibility: GenealogyVisibility.PUBLIC,
      },
      {
        surname: 'Phan',
        slug: 'ho-ba-noi',
        id: IDS.gGrandmaTrue,
        createdById: 'owner-bn',
        name: 'Gia phả họ Bà Nội',
        visibility: GenealogyVisibility.PUBLIC,
      },
      {
        surname: 'Vũ',
        slug: 'ho-ba-hai',
        id: IDS.gGrandmaCoWife,
        createdById: 'owner-bh',
        name: 'Gia phả họ Bà Hai Ông Nội',
        visibility: GenealogyVisibility.PUBLIC,
      },
    ];

    const persons: Record<
      string,
      {
        id: string;
        gender: Gender;
        avatarUrl: null;
        deathYear: null;
        commonName: null;
        fullName: string;
        birthYear: number;
        livingStatus: 'ALIVE';
        verificationStatus: 'CONFIRMED';
      }
    > = {
      [IDS.wifeY]: {
        id: IDS.wifeY,
        avatarUrl: null,
        birthYear: 1962,
        deathYear: null,
        commonName: null,
        fullName: 'Bà Y',
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
      [IDS.wifeZ]: {
        id: IDS.wifeZ,
        avatarUrl: null,
        birthYear: 1968,
        deathYear: null,
        commonName: null,
        fullName: 'Bà Z',
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
      [IDS.fatherX]: {
        avatarUrl: null,
        birthYear: 1960,
        deathYear: null,
        id: IDS.fatherX,
        commonName: null,
        fullName: 'Ông X',
        gender: Gender.MALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
      [IDS.childY1]: {
        avatarUrl: null,
        birthYear: 1990,
        deathYear: null,
        id: IDS.childY1,
        commonName: null,
        fullName: 'Con Y1',
        gender: Gender.MALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
      [IDS.childZ1]: {
        avatarUrl: null,
        birthYear: 1995,
        deathYear: null,
        id: IDS.childZ1,
        commonName: null,
        fullName: 'Con Z1',
        gender: Gender.MALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
      [IDS.childZ2]: {
        avatarUrl: null,
        birthYear: 1998,
        deathYear: null,
        id: IDS.childZ2,
        commonName: null,
        fullName: 'Con Z2',
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
      [IDS.grandfather]: {
        avatarUrl: null,
        birthYear: 1930,
        deathYear: null,
        commonName: null,
        gender: Gender.MALE,
        id: IDS.grandfather,
        fullName: 'Ông Nội G',
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
      [IDS.grandmaTrue]: {
        avatarUrl: null,
        birthYear: 1932,
        deathYear: null,
        commonName: null,
        id: IDS.grandmaTrue,
        fullName: 'Bà Nội GY',
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
      [IDS.grandmaCoWife]: {
        avatarUrl: null,
        birthYear: 1938,
        deathYear: null,
        commonName: null,
        fullName: 'Bà Hai GZ',
        gender: Gender.FEMALE,
        id: IDS.grandmaCoWife,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
    };

    const gpRows = [
      // Source clan gX
      ...Object.values(persons).map((p) => ({
        person: p,
        branch: null,
        branchId: null,
        personId: p.id,
        localName: null,
        branchRole: null,
        generationIndex: 1,
        genealogyId: IDS.gX,
        birthOrderInFamily: 1,
        genealogy: genealogies[0],
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
        isPrimaryAncestor: p.id === IDS.grandfather,
        isPatrilineal: [
          IDS.grandfather,
          IDS.fatherX,
          IDS.childY1,
          IDS.childZ1,
          IDS.childZ2,
        ].includes(p.id),
      })),
      // Natal profiles of wives in their own clans (isPatrilineal = true)
      {
        genealogyId: IDS.gY,
        isPatrilineal: true,
        personId: IDS.wifeY,
        genealogy: genealogies[1],
        privacyLevel: 'GENEALOGY',
        person: persons[IDS.wifeY],
      },
      {
        genealogyId: IDS.gZ,
        isPatrilineal: true,
        personId: IDS.wifeZ,
        genealogy: genealogies[2],
        privacyLevel: 'GENEALOGY',
        person: persons[IDS.wifeZ],
      },
      {
        isPatrilineal: true,
        genealogy: genealogies[3],
        personId: IDS.grandmaTrue,
        privacyLevel: 'GENEALOGY',
        genealogyId: IDS.gGrandmaTrue,
        person: persons[IDS.grandmaTrue],
      },
      {
        isPatrilineal: true,
        genealogy: genealogies[4],
        privacyLevel: 'GENEALOGY',
        personId: IDS.grandmaCoWife,
        genealogyId: IDS.gGrandmaCoWife,
        person: persons[IDS.grandmaCoWife],
      },
    ];

    const marriages = [
      {
        marriageOrderA: 1,
        marriageOrderB: 1,
        status: 'CURRENT',
        id: IDS.mGrandTrue,
        genealogyId: IDS.gX,
        personAId: IDS.grandfather,
        personBId: IDS.grandmaTrue,
        personA: persons[IDS.grandfather],
        personB: persons[IDS.grandmaTrue],
      },
      {
        marriageOrderA: 2,
        marriageOrderB: 1,
        status: 'CURRENT',
        genealogyId: IDS.gX,
        id: IDS.mGrandCoWife,
        personAId: IDS.grandfather,
        personBId: IDS.grandmaCoWife,
        personA: persons[IDS.grandfather],
        personB: persons[IDS.grandmaCoWife],
      },
      {
        id: IDS.mXY,
        marriageOrderA: 1,
        marriageOrderB: 1,
        status: 'CURRENT',
        genealogyId: IDS.gX,
        personBId: IDS.wifeY,
        personAId: IDS.fatherX,
        personB: persons[IDS.wifeY],
        personA: persons[IDS.fatherX],
      },
      {
        id: IDS.mXZ,
        marriageOrderA: 2,
        marriageOrderB: 1,
        status: 'CURRENT',
        genealogyId: IDS.gX,
        personBId: IDS.wifeZ,
        personAId: IDS.fatherX,
        personB: persons[IDS.wifeZ],
        personA: persons[IDS.fatherX],
      },
    ];

    const pcEdges = [
      // Grandfather + GrandmaTrue -> Father X
      {
        id: 'pc-gx',
        birthOrder: 1,
        genealogyId: IDS.gX,
        childId: IDS.fatherX,
        parentId: IDS.grandfather,
        marriageId: IDS.mGrandTrue,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      // Father X + Wife Y -> Y1
      {
        id: 'pc-xy1',
        birthOrder: 1,
        genealogyId: IDS.gX,
        marriageId: IDS.mXY,
        childId: IDS.childY1,
        parentId: IDS.fatherX,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        id: 'pc-yy1',
        birthOrder: 1,
        genealogyId: IDS.gX,
        marriageId: IDS.mXY,
        parentId: IDS.wifeY,
        childId: IDS.childY1,
        relationType: ParentChildType.BIOLOGICAL_MOTHER,
      },
      // Father X + Wife Z -> Z1, Z2
      {
        id: 'pc-xz1',
        birthOrder: 2,
        genealogyId: IDS.gX,
        marriageId: IDS.mXZ,
        childId: IDS.childZ1,
        parentId: IDS.fatherX,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        id: 'pc-zz1',
        birthOrder: 1,
        genealogyId: IDS.gX,
        marriageId: IDS.mXZ,
        parentId: IDS.wifeZ,
        childId: IDS.childZ1,
        relationType: ParentChildType.BIOLOGICAL_MOTHER,
      },
      {
        id: 'pc-xz2',
        birthOrder: 3,
        genealogyId: IDS.gX,
        marriageId: IDS.mXZ,
        childId: IDS.childZ2,
        parentId: IDS.fatherX,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        id: 'pc-zz2',
        birthOrder: 2,
        genealogyId: IDS.gX,
        marriageId: IDS.mXZ,
        parentId: IDS.wifeZ,
        childId: IDS.childZ2,
        relationType: ParentChildType.BIOLOGICAL_MOTHER,
      },
    ];

    const userSelfMap: Record<string, string> = {
      'user-y1': IDS.childY1,
      'user-z1': IDS.childZ1,
      'user-z2': IDS.childZ2,
    };

    const mockPrisma = {
      genealogyAccess: {
        findMany: jest.fn(() => Promise.resolve([])),
        findUnique: jest.fn(() => Promise.resolve(null)),
      },
      marriage: {
        findMany: jest.fn(({ where }: any) =>
          Promise.resolve(marriages.filter((m) => m.genealogyId === where.genealogyId)),
        ),
      },
      parentChildRelationship: {
        findMany: jest.fn(({ where }: any) =>
          Promise.resolve(pcEdges.filter((e) => e.genealogyId === where.genealogyId)),
        ),
      },
      userPerson: {
        findMany: jest.fn(({ where }: any) => {
          const pid = userSelfMap[where.userId];
          return Promise.resolve(pid ? [{ personId: pid }] : []);
        }),
      },
      genealogy: {
        findFirst: jest.fn(({ where }: any) =>
          Promise.resolve(genealogies.find((g) => g.id === where.id) ?? null),
        ),
        findMany: jest.fn(({ where }: any) => {
          return Promise.resolve(
            genealogies.filter((g) => {
              if (where?.createdById && g.createdById !== where.createdById) return false;
              if (where?.visibility && g.visibility !== where.visibility) return false;
              return true;
            }),
          );
        }),
      },
      genealogyMember: {
        findMany: jest.fn(({ where }: any) => {
          if (['user-y1', 'user-z1', 'user-z2', 'member-no-self'].includes(where?.userId)) {
            return Promise.resolve([{ genealogyId: IDS.gX }]);
          }
          return Promise.resolve([]);
        }),
        findUnique: jest.fn(({ where }: any) => {
          const { userId, genealogyId } = where.genealogyId_userId;
          if (
            genealogyId === IDS.gX &&
            ['user-y1', 'user-z1', 'user-z2', 'member-no-self'].includes(userId)
          ) {
            return Promise.resolve({ role: 'MEMBER' });
          }
          return Promise.resolve(null);
        }),
      },
      genealogyPerson: {
        findMany: jest.fn(({ where }: any) => {
          return Promise.resolve(
            gpRows.filter((r) => {
              if (
                where?.genealogyId &&
                typeof where.genealogyId === 'string' &&
                r.genealogyId !== where.genealogyId
              )
                return false;
              if (where?.genealogyId?.in && !where.genealogyId.in.includes(r.genealogyId))
                return false;
              if (where?.isPatrilineal !== undefined && r.isPatrilineal !== where.isPatrilineal)
                return false;
              if (where?.personId?.in && !where.personId.in.includes(r.personId)) return false;
              return true;
            }),
          );
        }),
      },
    };

    const mockRbac = {
      hasPermission: jest.fn((userId: string) => Promise.resolve(userId === 'sys-admin')),
    };

    const authz = new ScopedAuthorizationService(
      mockPrisma as unknown as PrismaService,
      mockRbac as unknown as RbacService,
    );
    const treeService = new TreeService(mockPrisma as unknown as PrismaService, authz);

    return { authz, treeService };
  }

  it('Y1 opens maternal genealogy of Mother Y, and is BLOCKED from co-wife Z (even when Z is PUBLIC)', async () => {
    const { treeService } = createFixture();

    const targetY = await treeService.checkMaternalNavigation('user-y1', IDS.gX, IDS.wifeY);
    expect(targetY.genealogyId).toBe(IDS.gY);
    expect(targetY.connectorPersonId).toBe(IDS.wifeY);

    await expect(treeService.checkMaternalNavigation('user-y1', IDS.gX, IDS.wifeZ)).rejects.toThrow(
      ForbiddenException,
    );

    // Also verify traditional tree spouse payload for Y1 only exposes button on Y, null on Z
    const tree = await treeService.getTraditionalTree('user-y1', IDS.gX, {
      rootPersonId: IDS.fatherX,
    });
    const fatherNode = tree.roots[0];
    const spouseY = fatherNode.spouses.find((s) => s.personId === IDS.wifeY)!;
    const spouseZ = fatherNode.spouses.find((s) => s.personId === IDS.wifeZ)!;
    expect(spouseY.maternalGenealogy?.genealogyId).toBe(IDS.gY);
    expect(spouseZ.maternalGenealogy).toBeNull();
  });

  it('Z1 opens maternal genealogy of Mother Z, and is BLOCKED from co-wife Y', async () => {
    const { treeService } = createFixture();

    const targetZ = await treeService.checkMaternalNavigation('user-z1', IDS.gX, IDS.wifeZ);
    expect(targetZ.genealogyId).toBe(IDS.gZ);

    await expect(treeService.checkMaternalNavigation('user-z1', IDS.gX, IDS.wifeY)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('Z2 opens maternal genealogy of Mother Z, and is BLOCKED from co-wife Y', async () => {
    const { treeService } = createFixture();

    const targetZ = await treeService.checkMaternalNavigation('user-z2', IDS.gX, IDS.wifeZ);
    expect(targetZ.genealogyId).toBe(IDS.gZ);

    await expect(treeService.checkMaternalNavigation('user-z2', IDS.gX, IDS.wifeY)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('Multi-generation: Y1 opens true Paternal Grandmother GY, but is BLOCKED from Grandfather’s 2nd wife GZ', async () => {
    const { treeService } = createFixture();

    const grandma = await treeService.checkMaternalNavigation('user-y1', IDS.gX, IDS.grandmaTrue);
    expect(grandma.genealogyId).toBe(IDS.gGrandmaTrue);

    await expect(
      treeService.checkMaternalNavigation('user-y1', IDS.gX, IDS.grandmaCoWife),
    ).rejects.toThrow(ForbiddenException);
  });

  it('Bloodline alone does NOT grant access when Mother Y’s genealogy is PRIVATE without access grant (Section 7.3)', async () => {
    const { treeService } = createFixture({ gYPrivateWithoutGrant: true });

    await expect(treeService.checkMaternalNavigation('user-y1', IDS.gX, IDS.wifeY)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('Member without a verified SELF Person link in source genealogy cannot claim maternal navigation', async () => {
    const { treeService } = createFixture();

    await expect(
      treeService.checkMaternalNavigation('member-no-self', IDS.gX, IDS.wifeY),
    ).rejects.toThrow(ForbiddenException);
  });
});
