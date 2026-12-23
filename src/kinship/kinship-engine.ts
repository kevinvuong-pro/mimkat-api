import type {
  KinshipEdge,
  KinshipNode,
  KinshipStep,
  KinshipGraph,
  KinshipGender,
  KinshipConfidence,
  KinshipAlternative,
  KinshipLineageSide,
  KinshipRuleOverride,
  KinshipResolutionResult,
} from '@/kinship/kinship.types';
import { REGIONAL_RULESETS } from '@/kinship/regional-rules';
import { RelationshipPathFinder } from '@/kinship/relationship-path-finder';

export interface ResolveKinshipOptions {
  maxDepth?: number;
  maxPaths?: number;
  ruleSourceLabel?: string;
  regionCode?: 'vi-north' | 'vi-south' | 'vi-central';
  ruleOverrides?: Record<string, KinshipRuleOverride>;
}

/**
 * Pure GenerationResolver: computes signed generation delta from B to A.
 * Positive => A is in an older generation than B (+1 = parent, +2 = grandparent).
 * Negative => A is in a younger generation than B (-1 = child, -2 = grandchild).
 */
export class GenerationResolver {
  computeDelta(pathFromBToA: KinshipEdge[]): number {
    let delta = 0;
    for (const edge of pathFromBToA) {
      if (edge.kind === 'CHILD_TO_PARENT') delta += 1;
      else if (edge.kind === 'PARENT_TO_CHILD') delta -= 1;
    }
    return delta;
  }
}

/**
 * Pure LineageResolver: classifies relation branch relative to B.
 */
export class LineageResolver {
  resolve(graph: KinshipGraph, pathFromBToA: KinshipEdge[]): KinshipLineageSide {
    if (pathFromBToA.length === 0) return 'SELF';

    const kinds = pathFromBToA.map((e) => e.kind);
    if (
      kinds.every((k) => k === 'CHILD_TO_PARENT') ||
      kinds.every((k) => k === 'PARENT_TO_CHILD')
    ) {
      return 'DIRECT';
    }
    if (kinds.length === 1 && kinds[0] === 'SIBLING') return 'SIBLING';
    if (kinds.length === 1 && kinds[0] === 'MARRIAGE') return 'AFFINAL';

    const first = pathFromBToA[0];
    if (first.kind === 'CHILD_TO_PARENT') {
      const parentNode = graph.nodes.get(first.toId);
      const isPaternal = parentNode?.gender === 'MALE' || first.subType?.includes('FATHER');
      const isMaternal = parentNode?.gender === 'FEMALE' || first.subType?.includes('MOTHER');
      if (kinds.includes('MARRIAGE') && kinds.length === 2) {
        return isPaternal ? 'PATERNAL' : isMaternal ? 'MATERNAL' : 'AFFINAL';
      }
      if (isPaternal) return 'PATERNAL';
      if (isMaternal) return 'MATERNAL';
      return 'EXTENDED';
    }

    if (first.kind === 'MARRIAGE') {
      const hasParentChild = kinds.includes('CHILD_TO_PARENT') || kinds.includes('PARENT_TO_CHILD');
      return hasParentChild ? 'AFFINAL' : 'IN_LAW_PARENTS';
    }

    return 'EXTENDED';
  }
}

/**
 * Pure SeniorityResolver:
 * Compares seniority of personA vs personB using birth order FIRST,
 * then actual birth date ONLY as a supplementary tie-breaker when same generation.
 * Never overrides generation delta.
 */
export class SeniorityResolver {
  compareSameGeneration(
    nodeA: undefined | KinshipNode,
    nodeB: undefined | KinshipNode,
    edgesToA?: KinshipEdge,
    edgesToB?: KinshipEdge,
  ): { result: 'OLDER' | 'UNKNOWN' | 'YOUNGER'; source: 'NONE' | 'BIRTH_DATE' | 'BIRTH_ORDER' } {
    const orderA = edgesToA?.birthOrder ?? nodeA?.birthOrderInFamily ?? null;
    const orderB = edgesToB?.birthOrder ?? nodeB?.birthOrderInFamily ?? null;
    if (orderA !== null && orderB !== null && orderA !== orderB) {
      return { source: 'BIRTH_ORDER', result: orderA < orderB ? 'OLDER' : 'YOUNGER' };
    }

    if (
      nodeA?.birthYear !== undefined &&
      nodeA?.birthYear !== null &&
      nodeB?.birthYear !== undefined &&
      nodeB?.birthYear !== null
    ) {
      if (nodeA.birthYear !== nodeB.birthYear) {
        return {
          source: 'BIRTH_DATE',
          result: nodeA.birthYear < nodeB.birthYear ? 'OLDER' : 'YOUNGER',
        };
      }
      const mA = nodeA.birthMonth ?? 0;
      const mB = nodeB.birthMonth ?? 0;
      if (mA && mB && mA !== mB) {
        return { source: 'BIRTH_DATE', result: mA < mB ? 'OLDER' : 'YOUNGER' };
      }
    }

    return { source: 'NONE', result: 'UNKNOWN' };
  }
}

interface SemanticLabel {
  aCallsB: string;
  bCallsA: string;
  ruleKey: string;
  aSelfToB: string;
  bSelfToA: string;
  relationAOfB: string;
  relationBOfA: string;
  missingData: string[];
  confidence: KinshipConfidence;
  alternatives: KinshipAlternative[];
  seniorityA: 'EQUAL' | 'LOWER' | 'HIGHER' | 'UNKNOWN';
  seniorityB: 'EQUAL' | 'LOWER' | 'HIGHER' | 'UNKNOWN';
}

export class AddressingRulesEngine {
  applyOverrides(
    base: SemanticLabel,
    regionCode: 'vi-north' | 'vi-south' | 'vi-central',
    customOverrides?: Record<string, KinshipRuleOverride>,
    customSourceLabel?: string,
  ): { ruleSource: string; label: SemanticLabel } {
    const regional = REGIONAL_RULESETS[regionCode] ?? REGIONAL_RULESETS['vi-north'];
    const regOverride = regional.overrides[base.ruleKey];
    const custOverride = customOverrides?.[base.ruleKey];

    let label = { ...base };
    let ruleSource = `${regional.name} (${regional.code})`;

    if (regOverride) {
      label = {
        ...label,
        bCallsA: regOverride.callTarget ?? label.bCallsA,
        bSelfToA: regOverride.callSelf ?? label.bSelfToA,
        aCallsB: regOverride.reverseCallTarget ?? label.aCallsB,
        aSelfToB: regOverride.reverseCallSelf ?? label.aSelfToB,
        relationAOfB: regOverride.relationLabel ?? label.relationAOfB,
        relationBOfA: regOverride.reverseRelationLabel ?? label.relationBOfA,
      };
    }

    if (custOverride) {
      label = {
        ...label,
        bCallsA: custOverride.callTarget ?? label.bCallsA,
        bSelfToA: custOverride.callSelf ?? label.bSelfToA,
        aCallsB: custOverride.reverseCallTarget ?? label.aCallsB,
        aSelfToB: custOverride.reverseCallSelf ?? label.aSelfToB,
        relationAOfB: custOverride.relationLabel ?? label.relationAOfB,
        relationBOfA: custOverride.reverseRelationLabel ?? label.relationBOfA,
      };
      ruleSource = custOverride.source ?? customSourceLabel ?? 'Quy tắc riêng của gia phả';
    }

    return { label, ruleSource };
  }
}

export class KinshipExplanationService {
  buildStepLabel(graph: KinshipGraph, edge: KinshipEdge): string {
    const to = graph.nodes.get(edge.toId);
    const name = to?.fullName ?? edge.toId;
    if (edge.kind === 'CHILD_TO_PARENT') {
      if (edge.subType?.includes('FATHER'))
        return `Cha của ${graph.nodes.get(edge.fromId)?.fullName ?? edge.fromId} (${name})`;
      if (edge.subType?.includes('MOTHER'))
        return `Mẹ của ${graph.nodes.get(edge.fromId)?.fullName ?? edge.fromId} (${name})`;
      return `Cha/mẹ (${name})`;
    }
    if (edge.kind === 'PARENT_TO_CHILD') {
      return `Con (${name})`;
    }
    if (edge.kind === 'MARRIAGE') {
      return `Vợ/chồng (${name})`;
    }
    return `Anh/chị/em (${name})`;
  }

  buildPathText(graph: KinshipGraph, bId: string, path: KinshipEdge[]): string {
    const startName = graph.nodes.get(bId)?.fullName ?? bId;
    const parts = [startName];
    for (const edge of path) {
      const targetName = graph.nodes.get(edge.toId)?.fullName ?? edge.toId;
      parts.push(targetName);
    }
    return parts.join(' → ');
  }

  buildExplanation(
    nameA: string,
    nameB: string,
    result: Pick<
      KinshipResolutionResult,
      | 'aCallsB'
      | 'bCallsA'
      | 'confidence'
      | 'ruleSource'
      | 'lineageSide'
      | 'relationAOfB'
      | 'generationDelta'
    >,
  ): string {
    const genText =
      result.generationDelta === 0
        ? 'cùng thế hệ'
        : result.generationDelta > 0
          ? `${nameA} cao hơn ${nameB} ${result.generationDelta} thế hệ`
          : `${nameA} thấp hơn ${nameB} ${Math.abs(result.generationDelta)} thế hệ`;
    return `${nameB} gọi ${nameA} là ${result.bCallsA} (${result.relationAOfB}); ${nameA} gọi ${nameB} là ${result.aCallsB}. Khoảng cách: ${genText}, nhánh: ${result.lineageSide}, độ tin cậy: ${result.confidence}, quy tắc: ${result.ruleSource}.`;
  }
}

/**
 * Pure KinshipResolver orchestrating all sub-components.
 */
export class KinshipResolver {
  private readonly pathFinder = new RelationshipPathFinder();
  private readonly genResolver = new GenerationResolver();
  private readonly lineageResolver = new LineageResolver();
  private readonly seniorityResolver = new SeniorityResolver();
  private readonly addressingEngine = new AddressingRulesEngine();
  private readonly explanationService = new KinshipExplanationService();

  private genderWord(g: KinshipGender, male: string, female: string, fallback: string): string {
    if (g === 'MALE') return male;
    if (g === 'FEMALE') return female;
    return fallback;
  }

  private getDirectAncestorLabel(
    delta: number,
    gender: KinshipGender,
    lineageSide: KinshipLineageSide,
  ) {
    const side = lineageSide === 'MATERNAL' ? ' ngoại' : lineageSide === 'PATERNAL' ? ' nội' : '';
    if (delta === 1) {
      return {
        revCall: 'con',
        revLabel: 'con',
        call: this.genderWord(gender, 'bố', 'mẹ', 'cha/mẹ'),
        label: this.genderWord(gender, 'cha', 'mẹ', 'cha/mẹ'),
        ruleKey: gender === 'MALE' ? 'FATHER' : gender === 'FEMALE' ? 'MOTHER' : 'PARENT',
      };
    }
    if (delta === 2) {
      return {
        revCall: 'cháu',
        revLabel: `cháu${side}`,
        ruleKey: `GRANDPARENT_${lineageSide}`,
        call: this.genderWord(gender, 'ông', 'bà', 'ông/bà'),
        label: `${this.genderWord(gender, 'ông', 'bà', 'ông/bà')}${side}`,
      };
    }
    if (delta === 3) {
      return {
        call: 'cụ',
        revCall: 'chắt',
        revLabel: 'chắt',
        ruleKey: 'GREAT_GRANDPARENT',
        label: `cụ${this.genderWord(gender, ' ông', ' bà', '')}${side}`,
      };
    }
    if (delta === 4) {
      return {
        call: 'kỵ',
        revCall: 'chút',
        revLabel: 'chút',
        ruleKey: 'GREAT_GREAT_GRANDPARENT',
        label: `kỵ${this.genderWord(gender, ' ông', ' bà', '')}${side}`,
      };
    }
    return {
      call: 'cụ/tổ',
      revCall: 'cháu/chắt',
      ruleKey: `ANCESTOR_GEN_${delta}`,
      label: `tổ tiên đời thứ ${delta} (trên)`,
      revLabel: `hậu duệ đời thứ ${delta} (dưới)`,
    };
  }

  private getDirectDescendantLabel(deltaAbs: number, gender: KinshipGender) {
    if (deltaAbs === 1) {
      return {
        call: 'con',
        ruleKey: 'CHILD',
        label: this.genderWord(gender, 'con trai', 'con gái', 'con'),
      };
    }
    if (deltaAbs === 2) {
      return { call: 'cháu', label: 'cháu', ruleKey: 'GRANDCHILD' };
    }
    if (deltaAbs === 3) {
      return { call: 'chắt', label: 'chắt', ruleKey: 'GREAT_GRANDCHILD' };
    }
    if (deltaAbs === 4) {
      return { call: 'chút', label: 'chút', ruleKey: 'GREAT_GREAT_GRANDCHILD' };
    }
    return {
      call: 'cháu/chắt',
      ruleKey: `DESCENDANT_GEN_${deltaAbs}`,
      label: `hậu duệ đời thứ ${deltaAbs} (dưới)`,
    };
  }

  private classifyPath(
    graph: KinshipGraph,
    bId: string,
    aId: string,
    path: KinshipEdge[],
  ): SemanticLabel {
    const nodeA = graph.nodes.get(aId);
    const nodeB = graph.nodes.get(bId);
    const gA = nodeA?.gender ?? 'UNKNOWN';
    const gB = nodeB?.gender ?? 'UNKNOWN';
    const delta = this.genResolver.computeDelta(path);
    const pattern = path.map((e) => e.kind).join(',');
    const missingData: string[] = [];
    const alternatives: KinshipAlternative[] = [];

    const hasUncertainEdge = path.some((e) => e.status === 'POSSIBLE' || e.status === 'UNKNOWN');
    const hasConflictEdge = path.some((e) => e.status === 'CONFLICTED');
    const baseConfidence: KinshipConfidence = hasConflictEdge
      ? 'CONFLICTED'
      : hasUncertainEdge
        ? 'POSSIBLE'
        : 'CONFIRMED';

    // 1. Direct parent-child (len 1)
    if (pattern === 'CHILD_TO_PARENT') {
      const d = this.getDirectAncestorLabel(1, gA, 'DIRECT');
      const isAdoptive = path[0].subType?.includes('ADOPTIVE');
      const isStep = path[0].subType?.includes('STEP');
      const suffix = isAdoptive ? ' nuôi' : isStep ? ' dượng/kế' : '';
      return {
        missingData,
        alternatives,
        aCallsB: 'con',
        bCallsA: d.call,
        bSelfToA: 'con',
        aSelfToB: d.call,
        ruleKey: d.ruleKey,
        seniorityB: 'LOWER',
        seniorityA: 'HIGHER',
        confidence: baseConfidence,
        relationAOfB: `${d.label}${suffix}`,
        relationBOfA: `${d.revLabel}${suffix}`,
      };
    }

    if (pattern === 'PARENT_TO_CHILD') {
      const d = this.getDirectDescendantLabel(1, gA);
      const rev = this.getDirectAncestorLabel(1, gB, 'DIRECT');
      const isAdoptive = path[0].subType?.includes('ADOPTIVE');
      const suffix = isAdoptive ? ' nuôi' : '';
      return {
        missingData,
        alternatives,
        bCallsA: 'con',
        aSelfToB: 'con',
        aCallsB: rev.call,
        bSelfToA: rev.call,
        ruleKey: d.ruleKey,
        seniorityA: 'LOWER',
        seniorityB: 'HIGHER',
        confidence: baseConfidence,
        relationAOfB: `${d.label}${suffix}`,
        relationBOfA: `${rev.label}${suffix}`,
      };
    }

    // 2. Spouse (len 1)
    if (pattern === 'MARRIAGE') {
      const aRole = this.genderWord(gA, 'chồng', 'vợ', 'vợ/chồng');
      const bRole = this.genderWord(gB, 'chồng', 'vợ', 'vợ/chồng');
      return {
        missingData,
        alternatives,
        ruleKey: 'SPOUSE',
        relationAOfB: aRole,
        relationBOfA: bRole,
        seniorityA: 'EQUAL',
        seniorityB: 'EQUAL',
        confidence: baseConfidence,
        aCallsB: this.genderWord(gB, 'anh', 'em', bRole),
        bCallsA: this.genderWord(gA, 'anh', 'em', aRole),
        aSelfToB: this.genderWord(gB, 'em', 'anh', 'tôi'),
        bSelfToA: this.genderWord(gA, 'em', 'anh', 'tôi'),
      };
    }

    // 3. Direct ancestors / descendants (len >= 2)
    if (path.every((e) => e.kind === 'CHILD_TO_PARENT')) {
      const firstParent = graph.nodes.get(path[0].toId);
      const side: KinshipLineageSide =
        firstParent?.gender === 'MALE'
          ? 'PATERNAL'
          : firstParent?.gender === 'FEMALE'
            ? 'MATERNAL'
            : 'DIRECT';
      const d = this.getDirectAncestorLabel(delta, gA, side);
      return {
        missingData,
        alternatives,
        bCallsA: d.call,
        aSelfToB: d.call,
        aCallsB: d.revCall,
        ruleKey: d.ruleKey,
        bSelfToA: d.revCall,
        seniorityB: 'LOWER',
        seniorityA: 'HIGHER',
        relationAOfB: d.label,
        relationBOfA: d.revLabel,
        confidence: baseConfidence,
      };
    }

    if (path.every((e) => e.kind === 'PARENT_TO_CHILD')) {
      const abs = Math.abs(delta);
      const d = this.getDirectDescendantLabel(abs, gA);
      const firstChild = graph.nodes.get(path[0].toId);
      const side: KinshipLineageSide = firstChild?.gender === 'MALE' ? 'PATERNAL' : 'MATERNAL';
      const rev = this.getDirectAncestorLabel(abs, gB, side);
      return {
        missingData,
        alternatives,
        bCallsA: d.call,
        aSelfToB: d.call,
        aCallsB: rev.call,
        bSelfToA: rev.call,
        ruleKey: d.ruleKey,
        seniorityA: 'LOWER',
        seniorityB: 'HIGHER',
        relationAOfB: d.label,
        relationBOfA: rev.label,
        confidence: baseConfidence,
      };
    }

    // 4. Siblings (explicit edge OR up-down shared parent)
    if (pattern === 'SIBLING' || pattern === 'CHILD_TO_PARENT,PARENT_TO_CHILD') {
      const sub = path[0].subType;
      const qualifier =
        pattern === 'SIBLING'
          ? sub === 'PATERNAL_HALF'
            ? ' cùng cha khác mẹ'
            : sub === 'MATERNAL_HALF'
              ? ' cùng mẹ khác cha'
              : sub === 'ADOPTIVE'
                ? ' nuôi'
                : ' ruột'
          : ' ruột';

      const cmp = this.seniorityResolver.compareSameGeneration(
        nodeA,
        nodeB,
        pattern === 'CHILD_TO_PARENT,PARENT_TO_CHILD' ? path[1] : undefined,
        undefined,
      );

      if (cmp.result === 'OLDER') {
        const aCall = this.genderWord(gA, 'anh', 'chị', 'anh/chị');
        return {
          missingData,
          alternatives,
          aCallsB: 'em',
          bCallsA: aCall,
          bSelfToA: 'em',
          aSelfToB: aCall,
          seniorityB: 'LOWER',
          seniorityA: 'HIGHER',
          ruleKey: 'SIBLING_OLDER',
          relationBOfA: `em${qualifier}`,
          relationAOfB: `${aCall}${qualifier}`,
          confidence: cmp.source === 'BIRTH_ORDER' ? baseConfidence : 'INFERRED',
        };
      }
      if (cmp.result === 'YOUNGER') {
        const bCall = this.genderWord(gB, 'anh', 'chị', 'anh/chị');
        return {
          missingData,
          alternatives,
          bCallsA: 'em',
          aCallsB: bCall,
          aSelfToB: 'em',
          bSelfToA: bCall,
          seniorityA: 'LOWER',
          seniorityB: 'HIGHER',
          ruleKey: 'SIBLING_YOUNGER',
          relationAOfB: `em${qualifier}`,
          relationBOfA: `${bCall}${qualifier}`,
          confidence: cmp.source === 'BIRTH_ORDER' ? baseConfidence : 'INFERRED',
        };
      }

      missingData.push('Thiếu thứ tự sinh hoặc năm sinh để xác định anh/chị hay em');
      alternatives.push(
        {
          aCallsB: 'em',
          bCallsA: 'anh/chị',
          reason: 'Nếu A sinh trước B',
          relationLabel: `anh/chị${qualifier}`,
        },
        {
          bCallsA: 'em',
          aCallsB: 'anh/chị',
          reason: 'Nếu A sinh sau B',
          relationLabel: `em${qualifier}`,
        },
      );
      return {
        missingData,
        alternatives,
        aSelfToB: 'tôi/mình',
        bSelfToA: 'tôi/mình',
        aCallsB: 'anh/chị/em',
        bCallsA: 'anh/chị/em',
        seniorityA: 'UNKNOWN',
        seniorityB: 'UNKNOWN',
        confidence: 'POSSIBLE',
        ruleKey: 'SIBLING_UNKNOWN_ORDER',
        relationAOfB: `anh/chị/em${qualifier}`,
        relationBOfA: `anh/chị/em${qualifier}`,
      };
    }

    // 5. Uncle / Aunt (paternal: bác/chú/cô; maternal: cậu/dì)
    if (
      pattern === 'CHILD_TO_PARENT,CHILD_TO_PARENT,PARENT_TO_CHILD' ||
      pattern === 'CHILD_TO_PARENT,SIBLING'
    ) {
      const parentEdge = path[0];
      const parentNode = graph.nodes.get(parentEdge.toId);
      const isPaternal = parentNode?.gender === 'MALE' || parentEdge.subType?.includes('FATHER');
      const isMaternal = parentNode?.gender === 'FEMALE' || parentEdge.subType?.includes('MOTHER');
      const lastEdge = path[path.length - 1];
      const cmp = this.seniorityResolver.compareSameGeneration(
        nodeA,
        parentNode,
        pattern.endsWith('PARENT_TO_CHILD') ? lastEdge : undefined,
        undefined,
      );

      if (isPaternal) {
        if (gA === 'FEMALE') {
          return {
            missingData,
            alternatives,
            bCallsA: 'cô',
            aSelfToB: 'cô',
            aCallsB: 'cháu',
            bSelfToA: 'cháu',
            seniorityB: 'LOWER',
            relationBOfA: 'cháu',
            seniorityA: 'HIGHER',
            confidence: baseConfidence,
            relationAOfB: 'cô ruột bên nội',
            ruleKey: 'PATERNAL_AUNT_SISTER',
          };
        }
        if (cmp.result === 'OLDER') {
          return {
            missingData,
            alternatives,
            bCallsA: 'bác',
            aCallsB: 'cháu',
            aSelfToB: 'bác',
            bSelfToA: 'cháu',
            seniorityB: 'LOWER',
            relationBOfA: 'cháu',
            seniorityA: 'HIGHER',
            ruleKey: 'PATERNAL_UNCLE_OLDER',
            relationAOfB: 'bác ruột bên nội',
            confidence: cmp.source === 'BIRTH_ORDER' ? baseConfidence : 'INFERRED',
          };
        }
        if (cmp.result === 'YOUNGER') {
          return {
            missingData,
            alternatives,
            bCallsA: 'chú',
            aCallsB: 'cháu',
            aSelfToB: 'chú',
            bSelfToA: 'cháu',
            seniorityB: 'LOWER',
            relationBOfA: 'cháu',
            seniorityA: 'HIGHER',
            relationAOfB: 'chú ruột bên nội',
            ruleKey: 'PATERNAL_UNCLE_YOUNGER',
            confidence: cmp.source === 'BIRTH_ORDER' ? baseConfidence : 'INFERRED',
          };
        }
        missingData.push('Thiếu thứ tự sinh giữa cha của B và A để phân biệt bác hay chú');
        alternatives.push(
          {
            bCallsA: 'bác',
            aCallsB: 'cháu',
            reason: 'Nếu A lớn hơn cha của B',
            relationLabel: 'bác ruột bên nội',
          },
          {
            bCallsA: 'chú',
            aCallsB: 'cháu',
            reason: 'Nếu A nhỏ hơn cha của B',
            relationLabel: 'chú ruột bên nội',
          },
        );
        return {
          missingData,
          alternatives,
          aCallsB: 'cháu',
          bSelfToA: 'cháu',
          bCallsA: 'bác/chú',
          aSelfToB: 'bác/chú',
          seniorityB: 'LOWER',
          relationBOfA: 'cháu',
          seniorityA: 'HIGHER',
          confidence: 'POSSIBLE',
          relationAOfB: 'bác/chú bên nội',
          ruleKey: 'PATERNAL_UNCLE_UNKNOWN',
        };
      }

      if (isMaternal) {
        const isMale = gA === 'MALE';
        return {
          missingData,
          alternatives,
          aCallsB: 'cháu',
          bSelfToA: 'cháu',
          seniorityB: 'LOWER',
          relationBOfA: 'cháu',
          seniorityA: 'HIGHER',
          confidence: baseConfidence,
          bCallsA: isMale ? 'cậu' : 'dì',
          aSelfToB: isMale ? 'cậu' : 'dì',
          ruleKey: isMale ? 'MATERNAL_UNCLE' : 'MATERNAL_AUNT',
          relationAOfB: isMale ? 'cậu ruột bên ngoại' : 'dì ruột bên ngoại',
        };
      }
    }

    // 6. Reverse of Uncle/Aunt (Nephew / Niece)
    if (
      pattern === 'CHILD_TO_PARENT,PARENT_TO_CHILD,PARENT_TO_CHILD' ||
      pattern === 'SIBLING,PARENT_TO_CHILD'
    ) {
      return {
        missingData,
        alternatives,
        bCallsA: 'cháu',
        aSelfToB: 'cháu',
        seniorityA: 'LOWER',
        relationAOfB: 'cháu',
        seniorityB: 'HIGHER',
        confidence: 'INFERRED',
        ruleKey: 'NEPHEW_NIECE',
        aCallsB: this.genderWord(gB, 'bác/chú/cậu', 'cô/dì', 'bác/chú'),
        bSelfToA: this.genderWord(gB, 'bác/chú/cậu', 'cô/dì', 'bác/chú'),
        relationBOfA: this.genderWord(gB, 'bác/chú/cậu', 'cô/dì', 'bác/chú/cô/cậu/dì'),
      };
    }

    // 7. Parents-in-law (B -> spouse -> parent)
    if (pattern === 'MARRIAGE,CHILD_TO_PARENT') {
      const spouseNode = graph.nodes.get(path[0].toId);
      const sideLabel = spouseNode?.gender === 'MALE' ? 'chồng' : 'vợ';
      const parentLabel = this.genderWord(gA, 'bố', 'mẹ', 'cha/mẹ');
      return {
        missingData,
        alternatives,
        aCallsB: 'con',
        bSelfToA: 'con',
        seniorityB: 'LOWER',
        bCallsA: parentLabel,
        seniorityA: 'HIGHER',
        aSelfToB: parentLabel,
        ruleKey: 'PARENT_IN_LAW',
        confidence: baseConfidence,
        relationAOfB: `${parentLabel} ${sideLabel}`,
        relationBOfA: this.genderWord(gB, 'con rể', 'con dâu', 'con rể/dâu'),
      };
    }

    // 8. Cousins (same generation, delta === 0, up 2 down 2)
    if (
      delta === 0 &&
      (pattern === 'CHILD_TO_PARENT,CHILD_TO_PARENT,PARENT_TO_CHILD,PARENT_TO_CHILD' ||
        pattern === 'CHILD_TO_PARENT,SIBLING,PARENT_TO_CHILD')
    ) {
      const parentNode = graph.nodes.get(path[0].toId);
      const sideLabel =
        parentNode?.gender === 'MALE'
          ? 'bên nội'
          : parentNode?.gender === 'FEMALE'
            ? 'bên ngoại'
            : '';
      const cmp = this.seniorityResolver.compareSameGeneration(nodeA, nodeB);
      if (cmp.result === 'OLDER') {
        const call = this.genderWord(gA, 'anh', 'chị', 'anh/chị');
        return {
          missingData,
          alternatives,
          aCallsB: 'em',
          bCallsA: call,
          aSelfToB: call,
          bSelfToA: 'em',
          seniorityB: 'LOWER',
          seniorityA: 'HIGHER',
          ruleKey: 'COUSIN_OLDER',
          relationBOfA: `em họ ${sideLabel}`.trim(),
          relationAOfB: `${call} họ ${sideLabel}`.trim(),
          confidence: cmp.source === 'BIRTH_ORDER' ? 'INFERRED' : 'POSSIBLE',
        };
      }
      if (cmp.result === 'YOUNGER') {
        const revCall = this.genderWord(gB, 'anh', 'chị', 'anh/chị');
        return {
          missingData,
          alternatives,
          bCallsA: 'em',
          aSelfToB: 'em',
          aCallsB: revCall,
          bSelfToA: revCall,
          seniorityA: 'LOWER',
          seniorityB: 'HIGHER',
          ruleKey: 'COUSIN_YOUNGER',
          relationAOfB: `em họ ${sideLabel}`.trim(),
          relationBOfA: `${revCall} họ ${sideLabel}`.trim(),
          confidence: cmp.source === 'BIRTH_ORDER' ? 'INFERRED' : 'POSSIBLE',
        };
      }
      missingData.push('Thiếu thứ bậc nhánh hoặc năm sinh để xác định anh/chị họ hay em họ');
      return {
        missingData,
        alternatives,
        aSelfToB: 'mình',
        bSelfToA: 'mình',
        aCallsB: 'anh/chị/em',
        bCallsA: 'anh/chị/em',
        seniorityA: 'UNKNOWN',
        seniorityB: 'UNKNOWN',
        confidence: 'POSSIBLE',
        ruleKey: 'COUSIN_UNKNOWN',
        relationAOfB: `anh/chị/em họ ${sideLabel}`.trim(),
        relationBOfA: `anh/chị/em họ ${sideLabel}`.trim(),
      };
    }

    // 9. Extended / in-law fallback based strictly on generationDelta (never age!)
    if (delta > 0) {
      return {
        missingData,
        alternatives,
        aCallsB: 'cháu',
        bSelfToA: 'cháu',
        seniorityB: 'LOWER',
        seniorityA: 'HIGHER',
        confidence: 'INFERRED',
        ruleKey: `EXTENDED_SENIOR_${delta}`,
        relationAOfB: `họ hàng vai trên (+${delta} đời)`,
        relationBOfA: `họ hàng vai dưới (-${delta} đời)`,
        bCallsA: delta === 1 ? 'bác/chú/cô/cậu/dì' : 'ông/bà',
        aSelfToB: delta === 1 ? 'bác/chú/cô/cậu/dì' : 'ông/bà',
      };
    }
    if (delta < 0) {
      const abs = Math.abs(delta);
      return {
        missingData,
        alternatives,
        bCallsA: 'cháu',
        aSelfToB: 'cháu',
        seniorityA: 'LOWER',
        seniorityB: 'HIGHER',
        confidence: 'INFERRED',
        ruleKey: `EXTENDED_JUNIOR_${abs}`,
        relationAOfB: `họ hàng vai dưới (-${abs} đời)`,
        relationBOfA: `họ hàng vai trên (+${abs} đời)`,
        aCallsB: abs === 1 ? 'bác/chú/cô/cậu/dì' : 'ông/bà',
        bSelfToA: abs === 1 ? 'bác/chú/cô/cậu/dì' : 'ông/bà',
      };
    }

    return {
      missingData,
      alternatives,
      aSelfToB: 'mình/tôi',
      bSelfToA: 'mình/tôi',
      aCallsB: 'anh/chị/em',
      bCallsA: 'anh/chị/em',
      seniorityA: 'UNKNOWN',
      seniorityB: 'UNKNOWN',
      confidence: 'INFERRED',
      ruleKey: 'EXTENDED_SAME_GEN',
      relationAOfB: 'họ hàng cùng thế hệ',
      relationBOfA: 'họ hàng cùng thế hệ',
    };
  }

  resolve(
    graph: KinshipGraph,
    personAId: string,
    personBId: string,
    options?: ResolveKinshipOptions,
  ): KinshipResolutionResult {
    const nodeA = graph.nodes.get(personAId);
    const nodeB = graph.nodes.get(personBId);
    const nameA = nodeA?.fullName ?? personAId;
    const nameB = nodeB?.fullName ?? personBId;
    const regionCode = options?.regionCode ?? 'vi-north';

    if (personAId === personBId) {
      return {
        path: [],
        personAId,
        personBId,
        aCallsB: 'mình',
        bCallsA: 'mình',
        missingData: [],
        pathText: nameA,
        ruleKey: 'SELF',
        aSelfToB: 'mình',
        bSelfToA: 'mình',
        generationDelta: 0,
        lineageSide: 'SELF',
        seniorityA: 'EQUAL',
        seniorityB: 'EQUAL',
        candidatePathCount: 1,
        ruleSource: regionCode,
        confidence: 'CONFIRMED',
        isCrossGenealogy: false,
        possibleAlternatives: [],
        intermediatePersonIds: [],
        relationAOfB: 'chính mình',
        relationBOfA: 'chính mình',
        genealogiesUsed: nodeA?.genealogyIds ?? [],
        explanation: `${nameA} và ${nameB} là cùng một người.`,
      };
    }

    // Find paths from B -> A within authorized genealogies only
    const paths = this.pathFinder.findPaths(graph, personBId, personAId, {
      maxDepth: options?.maxDepth ?? 6,
      maxPaths: options?.maxPaths ?? 5,
    });

    if (paths.length === 0) {
      return {
        path: [],
        personAId,
        personBId,
        pathText: '',
        aCallsB: 'chưa rõ',
        bCallsA: 'chưa rõ',
        generationDelta: 0,
        ruleKey: 'UNKNOWN',
        aSelfToB: 'chưa rõ',
        bSelfToA: 'chưa rõ',
        genealogiesUsed: [],
        candidatePathCount: 0,
        confidence: 'UNKNOWN',
        seniorityA: 'UNKNOWN',
        seniorityB: 'UNKNOWN',
        lineageSide: 'UNKNOWN',
        ruleSource: regionCode,
        isCrossGenealogy: false,
        possibleAlternatives: [],
        intermediatePersonIds: [],
        relationAOfB: 'chưa đủ dữ liệu để xác định',
        relationBOfA: 'chưa đủ dữ liệu để xác định',
        explanation:
          'Không tìm thấy đường dẫn quan hệ trong phạm vi dữ liệu bạn được phép truy cập.',
        missingData: [
          'Chưa có đường dẫn quan hệ hoặc gia phả trung gian bị hạn chế quyền truy cập',
        ],
      };
    }

    const bestPath = paths[0];
    const generationDelta = this.genResolver.computeDelta(bestPath);
    const lineageSide = this.lineageResolver.resolve(graph, bestPath);
    const semantic = this.classifyPath(graph, personBId, personAId, bestPath);
    const { label, ruleSource } = this.addressingEngine.applyOverrides(
      semantic,
      regionCode,
      options?.ruleOverrides,
      options?.ruleSourceLabel,
    );

    const genealogiesUsed = [...new Set(bestPath.map((e) => e.genealogyId))];
    const isCrossGenealogy = genealogiesUsed.length > 1;
    const steps: KinshipStep[] = bestPath.map((edge) => ({
      edge,
      toId: edge.toId,
      fromId: edge.fromId,
      stepLabel: this.explanationService.buildStepLabel(graph, edge),
    }));
    const intermediatePersonIds = bestPath.slice(0, -1).map((e) => e.toId);
    const pathText = this.explanationService.buildPathText(graph, personBId, bestPath);

    const finalAlternatives = [...label.alternatives];
    if (paths.length > 1) {
      for (let i = 1; i < paths.length; i++) {
        const altSemantic = this.classifyPath(graph, personBId, personAId, paths[i]);
        if (altSemantic.relationAOfB !== label.relationAOfB) {
          finalAlternatives.push({
            aCallsB: altSemantic.aCallsB,
            bCallsA: altSemantic.bCallsA,
            relationLabel: altSemantic.relationAOfB,
            reason: `Đường dẫn thay thế (${this.explanationService.buildPathText(graph, personBId, paths[i])})`,
          });
        }
      }
    }

    const explanation = this.explanationService.buildExplanation(nameA, nameB, {
      ruleSource,
      lineageSide,
      generationDelta,
      aCallsB: label.aCallsB,
      bCallsA: label.bCallsA,
      confidence: label.confidence,
      relationAOfB: label.relationAOfB,
    });

    return {
      pathText,
      personAId,
      personBId,
      ruleSource,
      explanation,
      lineageSide,
      path: steps,
      genealogiesUsed,
      generationDelta,
      isCrossGenealogy,
      intermediatePersonIds,
      aCallsB: label.aCallsB,
      bCallsA: label.bCallsA,
      ruleKey: label.ruleKey,
      aSelfToB: label.aSelfToB,
      bSelfToA: label.bSelfToA,
      confidence: label.confidence,
      seniorityA: label.seniorityA,
      seniorityB: label.seniorityB,
      missingData: label.missingData,
      candidatePathCount: paths.length,
      relationAOfB: label.relationAOfB,
      relationBOfA: label.relationBOfA,
      possibleAlternatives: finalAlternatives,
    };
  }
}
