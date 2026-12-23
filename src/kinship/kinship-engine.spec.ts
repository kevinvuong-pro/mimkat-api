import { KinshipResolver } from '@/kinship/kinship-engine';
import type { KinshipNode } from '@/kinship/kinship.types';
import { buildKinshipGraph } from '@/kinship/relationship-path-finder';

const node = (
  id: string,
  fullName: string,
  gender: KinshipNode['gender'],
  extra?: Partial<KinshipNode>,
): KinshipNode => ({
  id,
  gender,
  fullName,
  genealogyIds: ['g1'],
  ...extra,
});

describe('KinshipResolver (25 required bidirectional scenarios)', () => {
  const resolver = new KinshipResolver();

  const baseNodes: KinshipNode[] = [
    // Generation 0: Great-great-grandparent (kỵ)
    node('ky', 'Cụ Tổ Kỵ', 'MALE', { birthYear: 1870 }),
    // Generation 1: Great-grandparent (cụ)
    node('cu', 'Cụ Ông', 'MALE', { birthYear: 1895 }),
    // Generation 2: Paternal & Maternal Grandparents
    node('ong_noi', 'Ông Nội', 'MALE', { birthYear: 1920 }),
    node('ba_noi', 'Bà Nội', 'FEMALE', { birthYear: 1922 }),
    node('ong_ngoai', 'Ông Ngoại', 'MALE', { birthYear: 1921, genealogyIds: ['g2'] }),
    node('ba_ngoai', 'Bà Ngoại', 'FEMALE', { birthYear: 1924, genealogyIds: ['g2'] }),
    // Generation 3: Father, Mother, Uncles, Aunts
    node('bac_trai', 'Bác Trai', 'MALE', { birthYear: 1945, birthOrderInFamily: 1 }),
    node('cha', 'Cha', 'MALE', { birthYear: 1950, birthOrderInFamily: 2 }),
    node('chu', 'Chú Út', 'MALE', { birthYear: 1955, birthOrderInFamily: 3 }),
    node('co', 'Cô Út', 'FEMALE', { birthYear: 1958, birthOrderInFamily: 4 }),
    node('me', 'Mẹ', 'FEMALE', { birthYear: 1952, genealogyIds: ['g1', 'g2'] }),
    node('me_ke', 'Vợ Hai', 'FEMALE', { birthYear: 1962 }),
    node('cau', 'Cậu', 'MALE', { birthYear: 1950, genealogyIds: ['g2'] }),
    node('di', 'Dì', 'FEMALE', { birthYear: 1956, genealogyIds: ['g2'] }),
    // Generation 4: Self, siblings, half-siblings, cousins, spouse
    node('anh_trai', 'Anh Trai', 'MALE', { birthYear: 1978, birthOrderInFamily: 1 }),
    node('toi', 'Tôi', 'MALE', { birthYear: 1982, birthOrderInFamily: 2 }),
    node('em_gai', 'Em Gái', 'FEMALE', { birthYear: 1985, birthOrderInFamily: 3 }),
    node('em_cung_cha', 'Em Cùng Cha Khác Mẹ', 'MALE', { birthYear: 1990 }),
    node('em_cung_me', 'Em Cùng Mẹ Khác Cha', 'FEMALE', { birthYear: 1992 }),
    node('anh_ho_noi', 'Anh Họ Nội', 'MALE', { birthYear: 1975 }),
    node('em_ho_ngoai', 'Em Họ Ngoại', 'FEMALE', { birthYear: 1988, genealogyIds: ['g2'] }),
    node('vo', 'Vợ', 'FEMALE', { birthYear: 1984 }),
    node('bo_vo', 'Bố Vợ', 'MALE', { birthYear: 1954 }),
    // Generation 5: Child
    node('con', 'Con Trai', 'MALE', { birthYear: 2010 }),
    // Ambiguous / missing order nodes
    node('sib_x', 'Người X', 'MALE'),
    node('sib_y', 'Người Y', 'MALE'),
    node('parent_xy', 'Cha XY', 'MALE'),
    // Conflicted edge node
    node('conf_a', 'Conf A', 'MALE'),
    node('conf_b', 'Conf B', 'MALE'),
    // Multi-generation descendant
    node('chau', 'Cháu', 'MALE', { birthYear: 2035 }),
  ];

  const baseEdges = [
    // Direct lineage
    {
      id: 'e1',
      aId: 'ky',
      bId: 'cu',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      id: 'e2',
      aId: 'cu',
      bId: 'ong_noi',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      id: 'e3',
      bId: 'ba_noi',
      aId: 'ong_noi',
      genealogyId: 'g1',
      subType: 'CURRENT',
      kind: 'MARRIAGE' as const,
      status: 'CONFIRMED' as const,
    },
    {
      id: 'e4',
      birthOrder: 1,
      aId: 'ong_noi',
      bId: 'bac_trai',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      id: 'e5',
      bId: 'cha',
      birthOrder: 2,
      aId: 'ong_noi',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      id: 'e6',
      bId: 'chu',
      birthOrder: 3,
      aId: 'ong_noi',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      id: 'e7',
      bId: 'co',
      birthOrder: 4,
      aId: 'ong_noi',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    // Cha marriages (polygamy / multiple marriages)
    {
      id: 'e8',
      bId: 'me',
      aId: 'cha',
      genealogyId: 'g1',
      subType: 'CURRENT',
      kind: 'MARRIAGE' as const,
      status: 'CONFIRMED' as const,
    },
    {
      id: 'e9',
      aId: 'cha',
      bId: 'me_ke',
      genealogyId: 'g1',
      subType: 'CURRENT',
      kind: 'MARRIAGE' as const,
      status: 'CONFIRMED' as const,
    },
    // Maternal side (in g2)
    {
      bId: 'me',
      id: 'e10',
      aId: 'ong_ngoai',
      genealogyId: 'g2',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      bId: 'me',
      id: 'e11',
      aId: 'ba_ngoai',
      genealogyId: 'g2',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_MOTHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      id: 'e12',
      bId: 'cau',
      aId: 'ong_ngoai',
      genealogyId: 'g2',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      bId: 'di',
      id: 'e13',
      aId: 'ong_ngoai',
      genealogyId: 'g2',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      id: 'e14',
      aId: 'cau',
      genealogyId: 'g2',
      bId: 'em_ho_ngoai',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    // Children of cha & me
    {
      id: 'e15',
      aId: 'cha',
      birthOrder: 1,
      bId: 'anh_trai',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      id: 'e16',
      aId: 'cha',
      bId: 'toi',
      birthOrder: 2,
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      id: 'e17',
      aId: 'cha',
      bId: 'em_gai',
      birthOrder: 3,
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      aId: 'me',
      id: 'e18',
      bId: 'toi',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_MOTHER',
      kind: 'PARENT_CHILD' as const,
    },
    // Half-siblings (explicit)
    {
      id: 'e19',
      aId: 'toi',
      genealogyId: 'g1',
      bId: 'em_cung_cha',
      kind: 'SIBLING' as const,
      subType: 'PATERNAL_HALF',
      status: 'CONFIRMED' as const,
    },
    {
      id: 'e20',
      aId: 'toi',
      bId: 'em_cung_me',
      genealogyId: 'g1',
      kind: 'SIBLING' as const,
      subType: 'MATERNAL_HALF',
      status: 'CONFIRMED' as const,
    },
    // Cousin paternal
    {
      id: 'e21',
      aId: 'bac_trai',
      bId: 'anh_ho_noi',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    // Spouse & in-law
    {
      bId: 'vo',
      id: 'e22',
      aId: 'toi',
      genealogyId: 'g1',
      subType: 'CURRENT',
      kind: 'MARRIAGE' as const,
      status: 'CONFIRMED' as const,
    },
    {
      bId: 'vo',
      id: 'e23',
      aId: 'bo_vo',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    // Descendants
    {
      id: 'e24',
      aId: 'toi',
      bId: 'con',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      id: 'e25',
      aId: 'con',
      bId: 'chau',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    // Missing birth order siblings
    {
      id: 'e26',
      bId: 'sib_x',
      aId: 'parent_xy',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    {
      id: 'e27',
      bId: 'sib_y',
      aId: 'parent_xy',
      genealogyId: 'g1',
      status: 'CONFIRMED' as const,
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
    },
    // Conflicted relationship
    {
      id: 'e28',
      aId: 'conf_a',
      bId: 'conf_b',
      genealogyId: 'g1',
      subType: 'BIOLOGICAL_FATHER',
      kind: 'PARENT_CHILD' as const,
      status: 'CONFLICTED' as const,
    },
  ];

  const fullGraph = buildKinshipGraph(baseNodes, baseEdges, ['g1', 'g2']);

  it('1. Cha và con (bidirectional)', () => {
    const res = resolver.resolve(fullGraph, 'cha', 'toi');
    expect(res.bCallsA).toBe('bố');
    expect(res.aCallsB).toBe('con');
    expect(res.generationDelta).toBe(1);
    expect(res.confidence).toBe('CONFIRMED');
  });

  it('2. Mẹ và con (bidirectional)', () => {
    const res = resolver.resolve(fullGraph, 'me', 'toi');
    expect(res.bCallsA).toBe('mẹ');
    expect(res.aCallsB).toBe('con');
    expect(res.generationDelta).toBe(1);
  });

  it('3. Ông bà và cháu', () => {
    const res = resolver.resolve(fullGraph, 'ong_noi', 'toi');
    expect(res.bCallsA).toBe('ông');
    expect(res.aCallsB).toBe('cháu');
    expect(res.relationAOfB).toContain('nội');
    expect(res.generationDelta).toBe(2);
  });

  it('4. Anh chị em ruột', () => {
    const older = resolver.resolve(fullGraph, 'anh_trai', 'toi');
    expect(older.bCallsA).toBe('anh');
    expect(older.aCallsB).toBe('em');
    const younger = resolver.resolve(fullGraph, 'em_gai', 'toi');
    expect(younger.bCallsA).toBe('em');
    expect(younger.aCallsB).toBe('anh');
  });

  it('5. Anh chị em cùng cha khác mẹ', () => {
    const res = resolver.resolve(fullGraph, 'em_cung_cha', 'toi');
    expect(res.relationAOfB).toContain('cùng cha khác mẹ');
    expect(res.bCallsA).toBe('em');
    expect(res.aCallsB).toBe('anh');
  });

  it('6. Anh chị em cùng mẹ khác cha', () => {
    const res = resolver.resolve(fullGraph, 'em_cung_me', 'toi');
    expect(res.relationAOfB).toContain('cùng mẹ khác cha');
  });

  it('7. Bác và cháu', () => {
    const res = resolver.resolve(fullGraph, 'bac_trai', 'toi');
    expect(res.bCallsA).toBe('bác');
    expect(res.aCallsB).toBe('cháu');
    expect(res.relationAOfB).toContain('bác');
  });

  it('8. Chú và cháu', () => {
    const res = resolver.resolve(fullGraph, 'chu', 'toi');
    expect(res.bCallsA).toBe('chú');
    expect(res.aCallsB).toBe('cháu');
  });

  it('9. Cô và cháu', () => {
    const res = resolver.resolve(fullGraph, 'co', 'toi');
    expect(res.bCallsA).toBe('cô');
    expect(res.aCallsB).toBe('cháu');
  });

  it('10. Cậu và cháu (bên ngoại)', () => {
    const res = resolver.resolve(fullGraph, 'cau', 'toi');
    expect(res.bCallsA).toBe('cậu');
    expect(res.aCallsB).toBe('cháu');
  });

  it('11. Dì và cháu (bên ngoại)', () => {
    const res = resolver.resolve(fullGraph, 'di', 'toi');
    expect(res.bCallsA).toBe('dì');
    expect(res.aCallsB).toBe('cháu');
  });

  it('12. Quan hệ anh chị em họ', () => {
    const res = resolver.resolve(fullGraph, 'anh_ho_noi', 'toi');
    expect(res.relationAOfB).toContain('anh họ');
    expect(res.bCallsA).toBe('anh');
    expect(res.aCallsB).toBe('em');
  });

  it('13. Quan hệ bên nội', () => {
    const res = resolver.resolve(fullGraph, 'ong_noi', 'toi');
    expect(res.relationAOfB).toContain('nội');
  });

  it('14. Quan hệ bên ngoại', () => {
    const res = resolver.resolve(fullGraph, 'ong_ngoai', 'toi');
    expect(res.relationAOfB).toContain('ngoại');
  });

  it('15. Quan hệ qua hôn nhân (vợ chồng & bố vợ)', () => {
    const spouse = resolver.resolve(fullGraph, 'vo', 'toi');
    expect(spouse.relationAOfB).toBe('vợ');
    const fil = resolver.resolve(fullGraph, 'bo_vo', 'toi');
    expect(fil.relationAOfB).toBe('bố vợ');
    expect(fil.bCallsA).toBe('bố');
  });

  it('16. Gia đình có nhiều vợ', () => {
    const res = resolver.resolve(fullGraph, 'me_ke', 'cha');
    expect(res.relationAOfB).toBe('vợ');
  });

  it('17. Người có nhiều cuộc hôn nhân (vẫn giữ quan hệ chính xác với vợ đầu)', () => {
    const res = resolver.resolve(fullGraph, 'me', 'cha');
    expect(res.relationAOfB).toBe('vợ');
  });

  it('18. Quan hệ giữa hai gia phả (g1 <-> g2)', () => {
    const res = resolver.resolve(fullGraph, 'cau', 'toi');
    expect(res.isCrossGenealogy).toBe(true);
    expect(res.genealogiesUsed).toEqual(expect.arrayContaining(['g1', 'g2']));
  });

  it('19. Quan hệ qua nhiều thế hệ (cụ / kỵ)', () => {
    const cu = resolver.resolve(fullGraph, 'cu', 'toi');
    expect(cu.generationDelta).toBe(3);
    expect(cu.bCallsA).toBe('cụ');
    const ky = resolver.resolve(fullGraph, 'ky', 'toi');
    expect(ky.generationDelta).toBe(4);
    expect(ky.bCallsA).toBe('kỵ');
  });

  it('20. Thiếu thông tin thứ tự sinh -> POSSIBLE + missingData', () => {
    const res = resolver.resolve(fullGraph, 'sib_x', 'sib_y');
    expect(res.confidence).toBe('POSSIBLE');
    expect(res.missingData.length).toBeGreaterThan(0);
    expect(res.possibleAlternatives.length).toBeGreaterThanOrEqual(2);
  });

  it('21. Thiếu thông tin cha mẹ (node cô lập) -> UNKNOWN', () => {
    const isolatedGraph = buildKinshipGraph(
      [node('iso_a', 'Iso A', 'MALE'), node('iso_b', 'Iso B', 'MALE')],
      [],
      ['g1'],
    );
    const res = resolver.resolve(isolatedGraph, 'iso_a', 'iso_b');
    expect(res.confidence).toBe('UNKNOWN');
  });

  it('22. Dữ liệu quan hệ mâu thuẫn -> CONFLICTED', () => {
    const res = resolver.resolve(fullGraph, 'conf_a', 'conf_b');
    expect(res.confidence).toBe('CONFLICTED');
  });

  it('23. Không có quyền truy cập gia phả trung gian (privacy gate)', () => {
    // User only has access to g1, NOT g2 (maternal genealogy)
    const restrictedGraph = buildKinshipGraph(baseNodes, baseEdges, ['g1']);
    const res = resolver.resolve(restrictedGraph, 'cau', 'toi');
    expect(res.confidence).toBe('UNKNOWN');
    expect(res.path.length).toBe(0);
    expect(res.genealogiesUsed).toEqual([]);
  });

  it('24. Nhiều đường dẫn khả dĩ (candidatePathCount >= 1)', () => {
    const multiEdges = [
      ...baseEdges,
      {
        aId: 'cha',
        id: 'e_extra',
        bId: 'anh_trai',
        subType: 'FULL',
        genealogyId: 'g1',
        kind: 'SIBLING' as const,
        status: 'INFERRED' as const,
      },
    ];
    const g = buildKinshipGraph(baseNodes, multiEdges, ['g1', 'g2']);
    const res = resolver.resolve(g, 'anh_trai', 'toi');
    expect(res.candidatePathCount).toBeGreaterThanOrEqual(1);
  });

  it('25. Quy tắc xưng hô riêng theo vùng miền / gia phả', () => {
    const central = resolver.resolve(fullGraph, 'co', 'toi', { regionCode: 'vi-central' });
    expect(central.bCallsA).toBe('o');
    expect(central.ruleSource).toContain('Trung Bộ');

    const south = resolver.resolve(fullGraph, 'cha', 'toi', { regionCode: 'vi-south' });
    expect(south.bCallsA).toBe('ba');

    const custom = resolver.resolve(fullGraph, 'cha', 'toi', {
      ruleOverrides: {
        FATHER: { ruleKey: 'FATHER', callTarget: 'thầy', source: 'Quy tắc riêng dòng họ Nguyễn' },
      },
    });
    expect(custom.bCallsA).toBe('thầy');
    expect(custom.ruleSource).toBe('Quy tắc riêng dòng họ Nguyễn');
  });

  it('Bonus: Tuổi thực tế không ghi đè thứ bậc thế hệ', () => {
    // Uncle is YOUNGER in age than nephew, but still +1 generation!
    const weirdNodes = [
      node('g_dad', 'Ông', 'MALE', { birthYear: 1940 }),
      node('dad', 'Cha', 'MALE', { birthYear: 1960, birthOrderInFamily: 1 }),
      node('young_uncle', 'Chú Trẻ', 'MALE', { birthYear: 1995, birthOrderInFamily: 2 }),
      node('older_nephew', 'Cháu Lớn', 'MALE', { birthYear: 1985 }),
    ];
    const weirdEdges = [
      {
        id: 'w1',
        bId: 'dad',
        aId: 'g_dad',
        birthOrder: 1,
        genealogyId: 'g1',
        status: 'CONFIRMED' as const,
        subType: 'BIOLOGICAL_FATHER',
        kind: 'PARENT_CHILD' as const,
      },
      {
        id: 'w2',
        aId: 'g_dad',
        birthOrder: 2,
        genealogyId: 'g1',
        bId: 'young_uncle',
        status: 'CONFIRMED' as const,
        subType: 'BIOLOGICAL_FATHER',
        kind: 'PARENT_CHILD' as const,
      },
      {
        id: 'w3',
        aId: 'dad',
        genealogyId: 'g1',
        bId: 'older_nephew',
        status: 'CONFIRMED' as const,
        subType: 'BIOLOGICAL_FATHER',
        kind: 'PARENT_CHILD' as const,
      },
    ];
    const g = buildKinshipGraph(weirdNodes, weirdEdges, ['g1']);
    const res = resolver.resolve(g, 'young_uncle', 'older_nephew');
    expect(res.generationDelta).toBe(1);
    expect(res.bCallsA).toBe('chú');
    expect(res.seniorityA).toBe('HIGHER');
  });
});
