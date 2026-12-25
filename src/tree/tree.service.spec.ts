import { ForbiddenException } from '@nestjs/common';

import { TreeService } from '@/tree/tree.service';
import { PrismaService } from '@/prisma/prisma.service';
import { Gender, ParentChildType } from '@/generated/prisma/client';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

describe('TreeService (Patrilineal Tree Rules, Multi-Wife Grouping, Daughters & IDOR)', () => {
  const mockPrisma = {
    person: { findMany: jest.fn() },
    marriage: { findMany: jest.fn() },
    genealogyPerson: { findMany: jest.fn() },
    siblingRelationship: { findMany: jest.fn() },
    parentChildRelationship: { findMany: jest.fn() },
  };
  const mockAuthz = {
    canAccessPerson: jest.fn(),
    assertGenealogyAccess: jest.fn(),
    getReadableGenealogyIds: jest.fn(),
    getAuthorizedMaternalTargetsMap: jest.fn(),
    isProfileVisibleForAccessLevel: jest.fn(() => true),
    sanitizePersonForAccessLevel: jest.fn((p: unknown) => p),
  };

  let service: TreeService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthz.assertGenealogyAccess.mockResolvedValue('PROPOSE');
    mockAuthz.getAuthorizedMaternalTargetsMap.mockResolvedValue(new Map());
    service = new TreeService(
      mockPrisma as unknown as PrismaService,
      mockAuthz as unknown as ScopedAuthorizationService,
    );
  });

  it('excludes married-in wives/husbands from becoming root nodes, groups children per marriage, and keeps daughters as leaf nodes without losing recordedChildrenCount', async () => {
    const persons = {
      wifeY: {
        id: 'p-y',
        avatarUrl: null,
        birthYear: 1953,
        deathYear: null,
        commonName: null,
        fullName: 'Vợ Y',
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
      },
      wifeZ: {
        id: 'p-z',
        avatarUrl: null,
        birthYear: 1958,
        deathYear: null,
        commonName: null,
        fullName: 'Vợ Z',
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
      },
      root: {
        id: 'p-root',
        avatarUrl: null,
        birthYear: 1950,
        deathYear: null,
        commonName: null,
        fullName: 'Ông X',
        gender: Gender.MALE,
        livingStatus: 'ALIVE',
      },
      sonY1: {
        id: 'p-y1',
        avatarUrl: null,
        birthYear: 1980,
        deathYear: null,
        commonName: null,
        gender: Gender.MALE,
        livingStatus: 'ALIVE',
        fullName: 'Con Trai Y1',
      },
      sonInLaw: {
        id: 'p-sil',
        avatarUrl: null,
        birthYear: 1983,
        deathYear: null,
        commonName: null,
        gender: Gender.MALE,
        fullName: 'Chồng Z1',
        livingStatus: 'ALIVE',
      },
      daughterZ1: {
        id: 'p-z1',
        avatarUrl: null,
        birthYear: 1985,
        deathYear: null,
        commonName: null,
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
        fullName: 'Con Gái Z1',
      },
      grandsonY1a: {
        id: 'p-y1a',
        avatarUrl: null,
        birthYear: 2010,
        deathYear: null,
        commonName: null,
        gender: Gender.MALE,
        livingStatus: 'ALIVE',
        fullName: 'Cháu Nội Y1a',
      },
      daughterChild: {
        id: 'p-dc',
        avatarUrl: null,
        birthYear: 2012,
        deathYear: null,
        commonName: null,
        gender: Gender.MALE,
        livingStatus: 'ALIVE',
        fullName: 'Cháu Ngoại (Con của Z1)',
      },
    };

    mockPrisma.genealogyPerson.findMany.mockResolvedValue([
      {
        branch: null,
        branchId: null,
        branchRole: null,
        generationIndex: 1,
        personId: 'p-root',
        isPatrilineal: true,
        person: persons.root,
        birthOrderInFamily: 1,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      {
        branch: null,
        branchId: null,
        personId: 'p-y',
        branchRole: null,
        generationIndex: 1,
        isPatrilineal: false,
        person: persons.wifeY,
        birthOrderInFamily: null,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      {
        branch: null,
        branchId: null,
        personId: 'p-z',
        branchRole: null,
        generationIndex: 1,
        isPatrilineal: false,
        person: persons.wifeZ,
        birthOrderInFamily: null,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      {
        branch: null,
        branchId: null,
        branchRole: null,
        personId: 'p-y1',
        generationIndex: 2,
        isPatrilineal: true,
        birthOrderInFamily: 1,
        person: persons.sonY1,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      {
        branch: null,
        branchId: null,
        branchRole: null,
        personId: 'p-y1a',
        generationIndex: 3,
        isPatrilineal: true,
        birthOrderInFamily: 1,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        person: persons.grandsonY1a,
        verificationStatus: 'CONFIRMED',
      },
      {
        branch: null,
        branchId: null,
        branchRole: null,
        personId: 'p-z1',
        generationIndex: 2,
        isPatrilineal: true,
        birthOrderInFamily: 2,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        person: persons.daughterZ1,
        verificationStatus: 'CONFIRMED',
      },
      {
        branch: null,
        branchId: null,
        branchRole: null,
        personId: 'p-sil',
        generationIndex: 2,
        isPatrilineal: false,
        birthOrderInFamily: null,
        isPrimaryAncestor: false,
        person: persons.sonInLaw,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      {
        branch: null,
        branchId: null,
        branchRole: null,
        personId: 'p-dc',
        generationIndex: 3,
        isPatrilineal: false,
        birthOrderInFamily: 1,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        person: persons.daughterChild,
        verificationStatus: 'CONFIRMED',
      },
    ]);

    mockPrisma.marriage.findMany.mockResolvedValue([
      {
        id: 'm-xy',
        personBId: 'p-y',
        marriageOrderA: 1,
        marriageOrderB: 1,
        status: 'CURRENT',
        personAId: 'p-root',
        personA: persons.root,
        personB: persons.wifeY,
      },
      {
        id: 'm-xz',
        personBId: 'p-z',
        marriageOrderA: 2,
        marriageOrderB: 1,
        status: 'CURRENT',
        personAId: 'p-root',
        personA: persons.root,
        personB: persons.wifeZ,
      },
      {
        id: 'm-z1',
        marriageOrderA: 1,
        marriageOrderB: 1,
        personAId: 'p-z1',
        status: 'CURRENT',
        personBId: 'p-sil',
        personB: persons.sonInLaw,
        personA: persons.daughterZ1,
      },
    ]);

    mockPrisma.parentChildRelationship.findMany.mockResolvedValue([
      // Y1 linked via m-xy
      {
        id: 'e1',
        birthOrder: 1,
        childId: 'p-y1',
        marriageId: 'm-xy',
        parentId: 'p-root',
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      // Z1 linked via mother edge (even without marriageId on father's edge -> tests fallback marriage resolution!)
      {
        id: 'e2',
        birthOrder: 2,
        childId: 'p-z1',
        marriageId: null,
        parentId: 'p-root',
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        id: 'e2m',
        birthOrder: 1,
        childId: 'p-z1',
        parentId: 'p-z',
        marriageId: null,
        relationType: ParentChildType.BIOLOGICAL_MOTHER,
      },
      // Son Y1's descendant Y1a
      {
        id: 'e3',
        birthOrder: 1,
        childId: 'p-y1a',
        marriageId: null,
        parentId: 'p-y1',
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      // Daughter Z1's child in DB
      {
        id: 'e4',
        birthOrder: 1,
        childId: 'p-dc',
        parentId: 'p-z1',
        marriageId: 'm-z1',
        relationType: ParentChildType.BIOLOGICAL_MOTHER,
      },
    ]);

    const tree = await service.getTraditionalTree('user-1', 'g1');

    // Only Ông X is root (married-in Wife Y, Wife Z, and Son-in-law are NOT erroneously turned into roots)
    expect(tree.roots.map((r) => r.personId)).toEqual(['p-root']);
    const root = tree.roots[0];

    // Displays both wives and separates childrenIds per marriage
    expect(root.spouses).toHaveLength(2);
    expect(root.spouses[0].personId).toBe('p-y');
    expect(root.spouses[0].childrenIds).toEqual(['p-y1']);
    expect(root.spouses[1].personId).toBe('p-z');
    expect(root.spouses[1].childrenIds).toEqual(['p-z1']);

    // Son Y1 is expandable and carries parentMarriageId = m-xy
    const sonNode = root.children.find((c) => c.personId === 'p-y1')!;
    expect(sonNode.isLeafInTraditionalView).toBe(false);
    expect(sonNode.parentMarriageId).toBe('m-xy');
    expect(sonNode.motherName).toBe('Vợ Y');
    expect(sonNode.children.map((c) => c.personId)).toEqual(['p-y1a']);

    // Daughter Z1 is a leaf in patrilineal view, shows husband, does NOT expand children in patrilineal view, yet preserves recordedChildrenCount = 1!
    const daughterNode = root.children.find((c) => c.personId === 'p-z1')!;
    expect(daughterNode.isLeafInTraditionalView).toBe(true);
    expect(daughterNode.parentMarriageId).toBe('m-xz');
    expect(daughterNode.motherName).toBe('Vợ Z');
    expect(daughterNode.spouses.map((s) => s.fullName)).toEqual(['Chồng Z1']);
    expect(daughterNode.children).toEqual([]);
    expect(daughterNode.recordedChildrenCount).toBe(1);
  });

  it('throws ForbiddenException when caller cannot access centerPersonId in RelationshipGraph (IDOR protection)', async () => {
    mockAuthz.getReadableGenealogyIds.mockResolvedValue(['g1']);
    mockAuthz.canAccessPerson.mockResolvedValue(false);

    await expect(
      service.getRelationshipGraph('attacker', 'secret-person', { genealogyId: 'g1' }),
    ).rejects.toThrow(ForbiddenException);

    expect(mockPrisma.person.findMany).not.toHaveBeenCalled();
  });
});
