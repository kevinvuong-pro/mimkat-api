export type KinshipGender = 'MALE' | 'OTHER' | 'FEMALE' | 'UNKNOWN';
export type KinshipConfidence = 'UNKNOWN' | 'INFERRED' | 'POSSIBLE' | 'CONFIRMED' | 'CONFLICTED';
export type KinshipLineageSide =
  | 'SELF'
  | 'DIRECT'
  | 'AFFINAL'
  | 'SIBLING'
  | 'UNKNOWN'
  | 'EXTENDED'
  | 'MATERNAL'
  | 'PATERNAL'
  | 'IN_LAW_PARENTS';

export type KinshipEdgeKind = 'SIBLING' | 'MARRIAGE' | 'CHILD_TO_PARENT' | 'PARENT_TO_CHILD';

export interface KinshipNode {
  id: string;
  fullName: string;
  gender: KinshipGender;
  genealogyIds: string[];
  birthDay?: null | number;
  birthYear?: null | number;
  birthMonth?: null | number;
  generationIndex?: null | number;
  birthOrderInFamily?: null | number;
}

export interface KinshipEdge {
  id: string;
  toId: string;
  fromId: string;
  subType?: string; // BIOLOGICAL_FATHER, ADOPTIVE_MOTHER, FULL, PATERNAL_HALF, CURRENT, etc.
  genealogyId: string;
  kind: KinshipEdgeKind;
  status: KinshipConfidence;
  birthOrder?: null | number;
  marriageId?: null | string;
}

export interface KinshipGraph {
  nodes: Map<string, KinshipNode>;
  /** Explicit allow-list of genealogy IDs visible to the caller */
  authorizedGenealogyIds: Set<string>;
  adjacency: Map<string, KinshipEdge[]>;
}

export interface KinshipStep {
  toId: string;
  fromId: string;
  edge: KinshipEdge;
  stepLabel: string;
}

export interface KinshipRuleOverride {
  source?: string;
  ruleKey?: string;
  callSelf?: string;
  callTarget?: string;
  relationLabel?: string;
  reverseCallSelf?: string;
  reverseCallTarget?: string;
  reverseRelationLabel?: string;
}

export interface RegionalRuleSetProfile {
  name: string;
  region: string;
  code: 'vi-north' | 'vi-south' | 'vi-central';
  overrides: Record<string, KinshipRuleOverride>;
}

export interface KinshipAlternative {
  reason: string;
  aCallsB: string;
  bCallsA: string;
  relationLabel: string;
}

export interface KinshipResolutionResult {
  /** What A calls B */
  aCallsB: string;
  /** What B calls A */
  bCallsA: string;
  ruleKey: string;
  /** What A calls themselves when speaking to B */
  aSelfToB: string;
  /** What B calls themselves when speaking to A */
  bSelfToA: string;
  pathText: string;
  personAId: string;
  personBId: string;
  ruleSource: string;
  explanation: string;
  path: KinshipStep[];
  /** Relation of A with respect to B ("A là ... của B") */
  relationAOfB: string;
  /** Relation of B with respect to A ("B là ... của A") */
  relationBOfA: string;
  missingData: string[];
  /** Positive means A is older generation than B (e.g. +1 = parent of B) */
  generationDelta: number;
  genealogiesUsed: string[];
  isCrossGenealogy: boolean;
  candidatePathCount: number;
  confidence: KinshipConfidence;
  intermediatePersonIds: string[];
  lineageSide: KinshipLineageSide;
  possibleAlternatives: KinshipAlternative[];
  /** Seniority of A compared to B */
  seniorityA: 'EQUAL' | 'LOWER' | 'HIGHER' | 'UNKNOWN';
  seniorityB: 'EQUAL' | 'LOWER' | 'HIGHER' | 'UNKNOWN';
}
