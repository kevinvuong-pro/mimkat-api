import { TreeService } from '@/tree/tree.service';
import { PrismaService } from '@/prisma/prisma.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { Gender, MembershipRole, ParentChildType } from '@/generated/prisma/client';

describe('TreeService (Unified Person Model, Patrilineal Rules, Daughters & Unlinked Members)', () => {
  const mockPrisma = {
    person: { findMany: jest.fn() },
    marriage: { findMany: jest.fn() },
    parentChildRelationship: { findMany: jest.fn() },
  };
  const mockMemberships = {
    assertCanReadGenealogy: jest.fn(),
  };

  let service: TreeService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockMemberships.assertCanReadGenealogy.mockResolvedValue({
      id: 'm1',
      genealogyId: 'g1',
      role: MembershipRole.MEMBER,
    });
    service = new TreeService(
      mockPrisma as unknown as PrismaService,
      mockMemberships as unknown as MembershipsService,
    );
  });

  it('excludes married-in spouses from roots, groups children per marriage, keeps daughters as leaf nodes, and reports unlinked members', async () => {
    const persons = {
      root: {
        id: 'p-root',
        avatarUrl: null,
        birthYear: 1950,
        deathYear: null,
        commonName: null,
        fullName: 'Ông X',
        generationIndex: 1,
        gender: Gender.MALE,
        isPatrilineal: true,
        birthOrderInFamily: 1,
        livingStatus: 'ALIVE',
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      wifeY: {
        id: 'p-y',
        avatarUrl: null,
        birthYear: 1953,
        deathYear: null,
        commonName: null,
        fullName: 'Vợ Y',
        generationIndex: 1,
        isPatrilineal: false,
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
        birthOrderInFamily: null,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      wifeZ: {
        id: 'p-z',
        avatarUrl: null,
        birthYear: 1958,
        deathYear: null,
        commonName: null,
        fullName: 'Vợ Z',
        generationIndex: 1,
        isPatrilineal: false,
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
        birthOrderInFamily: null,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      sonY1: {
        id: 'p-y1',
        avatarUrl: null,
        birthYear: 1980,
        deathYear: null,
        commonName: null,
        generationIndex: 2,
        gender: Gender.MALE,
        isPatrilineal: true,
        birthOrderInFamily: 1,
        livingStatus: 'ALIVE',
        fullName: 'Con Trai Y1',
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      sonInLaw: {
        id: 'p-sil',
        avatarUrl: null,
        birthYear: 1983,
        deathYear: null,
        commonName: null,
        generationIndex: 2,
        gender: Gender.MALE,
        fullName: 'Chồng Z1',
        isPatrilineal: false,
        livingStatus: 'ALIVE',
        birthOrderInFamily: null,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      daughterZ1: {
        id: 'p-z1',
        avatarUrl: null,
        birthYear: 1985,
        deathYear: null,
        commonName: null,
        generationIndex: 2,
        isPatrilineal: true,
        birthOrderInFamily: 2,
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
        fullName: 'Con Gái Z1',
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      grandsonY1a: {
        id: 'p-y1a',
        avatarUrl: null,
        birthYear: 2010,
        deathYear: null,
        commonName: null,
        generationIndex: 3,
        gender: Gender.MALE,
        isPatrilineal: true,
        birthOrderInFamily: 1,
        livingStatus: 'ALIVE',
        fullName: 'Cháu Nội Y1a',
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      daughterChild: {
        id: 'p-dc',
        avatarUrl: null,
        birthYear: 2012,
        deathYear: null,
        commonName: null,
        generationIndex: 3,
        gender: Gender.MALE,
        isPatrilineal: false,
        birthOrderInFamily: 1,
        livingStatus: 'ALIVE',
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
        fullName: 'Cháu Ngoại (Con của Z1)',
      },
    };

    mockPrisma.person.findMany.mockResolvedValue(Object.values(persons));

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
      {
        id: 'e1',
        birthOrder: 1,
        childId: 'p-y1',
        marriageId: 'm-xy',
        parentId: 'p-root',
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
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
      {
        id: 'e3',
        birthOrder: 1,
        childId: 'p-y1a',
        marriageId: null,
        parentId: 'p-y1',
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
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

    expect(tree.roots.map((r) => r.personId)).toEqual(['p-root']);
    const root = tree.roots[0];

    expect(root.spouses).toHaveLength(2);
    expect(root.spouses[0].personId).toBe('p-y');
    expect(root.spouses[0].childrenIds).toEqual(['p-y1']);
    expect(root.spouses[1].personId).toBe('p-z');
    expect(root.spouses[1].childrenIds).toEqual(['p-z1']);

    const sonNode = root.children.find((c) => c.personId === 'p-y1')!;
    expect(sonNode.isLeafInTraditionalView).toBe(false);
    expect(sonNode.parentMarriageId).toBe('m-xy');
    expect(sonNode.motherName).toBe('Vợ Y');
    expect(sonNode.children.map((c) => c.personId)).toEqual(['p-y1a']);

    const daughterNode = root.children.find((c) => c.personId === 'p-z1')!;
    expect(daughterNode.isLeafInTraditionalView).toBe(true);
    expect(daughterNode.parentMarriageId).toBe('m-xz');
    expect(daughterNode.motherName).toBe('Vợ Z');
    expect(daughterNode.spouses.map((s) => s.fullName)).toEqual(['Chồng Z1']);
    expect(daughterNode.children).toEqual([]);
    expect(daughterNode.recordedChildrenCount).toBe(1);

    // Daughter's child is intentionally hidden behind leaf node, NOT reported as unlinked
    expect(tree.unlinkedMembers).toEqual([]);
  });

  it('reports orphan members in unlinkedMembers when a primary ancestor exists', async () => {
    mockPrisma.person.findMany.mockResolvedValue([
      {
        id: 'p-root',
        generationIndex: 1,
        fullName: 'Thủy Tổ',
        gender: Gender.MALE,
        isPatrilineal: true,
        isPrimaryAncestor: true,
        livingStatus: 'DECEASED',
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
      },
      {
        id: 'p-orphan',
        generationIndex: 3,
        gender: Gender.MALE,
        isPatrilineal: true,
        livingStatus: 'ALIVE',
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        fullName: 'Người Bị Đứt Nhánh',
        verificationStatus: 'CONFIRMED',
      },
    ]);
    mockPrisma.marriage.findMany.mockResolvedValue([]);
    mockPrisma.parentChildRelationship.findMany.mockResolvedValue([]);

    const tree = await service.getTraditionalTree('user-1', 'g1');
    expect(tree.roots.map((r) => r.personId)).toEqual(['p-root']);
    expect(tree.unlinkedMembers.map((u) => u.personId)).toEqual(['p-orphan']);
  });

  it('promotes a newly added parent above a primary ancestor so spouse and child edges stay connected', async () => {
    const father = {
      id: 'p-123',
      fullName: '123',
      birthYear: 1840,
      deathYear: null,
      avatarUrl: null,
      commonName: null,
      generationIndex: 1,
      gender: Gender.MALE,
      isPatrilineal: true,
      livingStatus: 'DECEASED',
      birthOrderInFamily: null,
      isPrimaryAncestor: false,
      privacyLevel: 'GENEALOGY',
      verificationStatus: 'CONFIRMED',
    };
    const wife = {
      id: 'p-vo-123',
      birthYear: 1845,
      deathYear: null,
      avatarUrl: null,
      commonName: null,
      fullName: 'VO 123',
      generationIndex: 1,
      isPatrilineal: false,
      gender: Gender.FEMALE,
      livingStatus: 'DECEASED',
      birthOrderInFamily: null,
      isPrimaryAncestor: false,
      privacyLevel: 'GENEALOGY',
      verificationStatus: 'CONFIRMED',
    };
    const sonPrimary = {
      id: 'p-khoi',
      birthYear: 1865,
      deathYear: 1938,
      avatarUrl: null,
      commonName: null,
      generationIndex: 1,
      gender: Gender.MALE,
      isPatrilineal: true,
      birthOrderInFamily: 1,
      isPrimaryAncestor: true,
      livingStatus: 'DECEASED',
      privacyLevel: 'GENEALOGY',
      fullName: 'Nguyễn Công Khởi',
      verificationStatus: 'CONFIRMED',
    };

    mockPrisma.person.findMany.mockResolvedValue([father, wife, sonPrimary]);
    mockPrisma.marriage.findMany.mockResolvedValue([
      {
        id: 'm-x',
        personA: father,
        personB: wife,
        marriageOrderA: 1,
        marriageOrderB: 1,
        personAId: 'p-123',
        status: 'CURRENT',
        personBId: 'p-vo-123',
      },
    ]);
    mockPrisma.parentChildRelationship.findMany.mockResolvedValue([
      {
        id: 'pc-1',
        birthOrder: 1,
        marriageId: 'm-x',
        parentId: 'p-123',
        childId: 'p-khoi',
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        id: 'pc-2',
        birthOrder: 1,
        marriageId: 'm-x',
        childId: 'p-khoi',
        parentId: 'p-vo-123',
        relationType: ParentChildType.BIOLOGICAL_MOTHER,
      },
    ]);

    const tree = await service.getTraditionalTree('user-1', 'g1');

    expect(tree.roots.map((r) => r.personId)).toEqual(['p-123']);
    expect(tree.roots[0].spouses.map((s) => s.personId)).toEqual(['p-vo-123']);
    expect(tree.roots[0].children.map((c) => c.personId)).toEqual(['p-khoi']);
    expect(tree.roots[0].children[0].motherName).toBe('VO 123');
    expect(tree.unlinkedMembers).toEqual([]);
  });
});
