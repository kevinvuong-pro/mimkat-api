import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '@/prisma/prisma.service';
import { MembershipsService } from '@/memberships/memberships.service';
import { Gender, MembershipRole, ParentChildType } from '@/generated/prisma/client';
import { isVisibilityAllowed, sanitizeLivingPerson } from '@/common/utils/genealogy-privacy.util';

export interface TreeSpouseView {
  gender: Gender;
  fullName: string;
  personId: string;
  marriageId: string;
  livingStatus: string;
  childrenIds: string[];
  marriageStatus: string;
  birthYear: null | number;
  deathYear: null | number;
  commonName: null | string;
  marriageOrder: null | number;
}

export interface TraditionalTreeNode {
  gender: Gender;
  fullName: string;
  personId: string;
  livingStatus: string;
  avatarUrl: null | string;
  birthYear: null | number;
  deathYear: null | number;
  commonName: null | string;
  motherName: null | string;
  spouses: TreeSpouseView[];
  verificationStatus: string;
  recordedChildrenCount: number;
  generationIndex: null | number;
  children: TraditionalTreeNode[];
  parentMarriageId: null | string;
  unassignedChildrenCount: number;
  /** In traditional patrilineal view, daughters are leaf nodes visually while keeping full data in DB */
  isLeafInTraditionalView: boolean;
  birthOrderInFamily: null | number;
}

export interface UnlinkedTreeMember {
  gender: Gender;
  fullName: string;
  personId: string;
  livingStatus: string;
  isPatrilineal: boolean;
  birthYear: null | number;
  deathYear: null | number;
  generationIndex: null | number;
}

@Injectable()
export class TreeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly membershipsService: MembershipsService,
  ) {}

  /**
   * Traditional Family Tree (Patrilineal — Cây gia phả họ nội):
   * - Strictly scoped to approved members of `genealogyId`.
   * - Reads directly from `persons` (single unified table per genealogy).
   * - Sons are internal expandable nodes displaying all wives/marriages and children grouped per marriage.
   * - Daughters are visually marked as leaf nodes (`children: []`, `recordedChildrenCount` preserved).
   * - Reports any `unlinkedMembers` that exist in the genealogy but are not reachable from `roots`
   *   so data is never silently hidden on the UI.
   */
  async getTraditionalTree(
    userId: string,
    genealogyId: string,
    options?: { maxDepth?: number; rootPersonId?: string },
  ) {
    const membership = await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    const canManage = membership.role === MembershipRole.ADMIN;
    const canViewSensitive = canManage;
    const maxDepth = Math.min(Math.max(options?.maxDepth ?? 20, 1), 30);

    const [rawPersons, parentChildren, marriages] = await Promise.all([
      this.prisma.person.findMany({
        where: {
          genealogyId,
          deletedAt: null,
        },
        orderBy: [{ generationIndex: 'asc' }, { birthOrderInFamily: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.parentChildRelationship.findMany({
        where: { genealogyId, deletedAt: null },
        orderBy: [{ birthOrder: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.marriage.findMany({
        where: { genealogyId, deletedAt: null },
        include: { personA: true, personB: true },
        orderBy: [{ marriageOrderA: 'asc' }, { startYear: 'asc' }],
      }),
    ]);

    const visiblePersons = rawPersons.filter((p) => isVisibilityAllowed(p.privacyLevel, canManage));
    const allPersonIds = new Set(rawPersons.map((p) => p.id));
    const personMap = new Map(visiblePersons.map((p) => [p.id, p]));
    const childrenByParent = new Map<string, typeof parentChildren>();
    const parentsByChild = new Map<string, typeof parentChildren>();
    const hasParentInRawSet = new Set<string>();

    for (const rel of parentChildren) {
      // Track parent existence against the FULL set so hidden PRIVATE parents
      // never cause their children to be falsely promoted as root ancestors.
      if (allPersonIds.has(rel.parentId) && allPersonIds.has(rel.childId)) {
        hasParentInRawSet.add(rel.childId);
      }
      if (!personMap.has(rel.parentId) || !personMap.has(rel.childId)) continue;

      const cList = childrenByParent.get(rel.parentId) ?? [];
      cList.push(rel);
      childrenByParent.set(rel.parentId, cList);

      const pList = parentsByChild.get(rel.childId) ?? [];
      pList.push(rel);
      parentsByChild.set(rel.childId, pList);
    }

    const marriagesByPerson = new Map<string, typeof marriages>();
    const marriageById = new Map(marriages.map((m) => [m.id, m]));
    for (const m of marriages) {
      const listA = marriagesByPerson.get(m.personAId) ?? [];
      listA.push(m);
      marriagesByPerson.set(m.personAId, listA);

      const listB = marriagesByPerson.get(m.personBId) ?? [];
      listB.push(m);
      marriagesByPerson.set(m.personBId, listB);
    }

    const resolveChildMarriageForParent = (
      parentId: string,
      edge: (typeof parentChildren)[number],
      personMarriages: typeof marriages,
    ): null | string => {
      if (edge.marriageId && marriageById.has(edge.marriageId)) {
        const m = marriageById.get(edge.marriageId)!;
        if (m.personAId === parentId || m.personBId === parentId) {
          return edge.marriageId;
        }
      }

      const childParentEdges = parentsByChild.get(edge.childId) ?? [];
      for (const otherEdge of childParentEdges) {
        if (otherEdge.parentId === parentId) continue;
        if (
          otherEdge.relationType === ParentChildType.STEP_FATHER ||
          otherEdge.relationType === ParentChildType.STEP_MOTHER
        ) {
          continue;
        }
        if (otherEdge.marriageId) {
          const m = marriageById.get(otherEdge.marriageId);
          if (m && (m.personAId === parentId || m.personBId === parentId)) {
            return m.id;
          }
        }
        const matchingMarriages = personMarriages.filter(
          (m) => m.personAId === otherEdge.parentId || m.personBId === otherEdge.parentId,
        );
        if (matchingMarriages.length === 1) {
          return matchingMarriages[0].id;
        }
      }

      return null;
    };

    const placedInTree = new Set<string>();
    const hiddenUnderDaughterLeaf = new Set<string>();

    const markDescendantsAsDaughterHidden = (personId: string, seen: Set<string>) => {
      if (seen.has(personId)) return;
      seen.add(personId);
      for (const edge of childrenByParent.get(personId) ?? []) {
        hiddenUnderDaughterLeaf.add(edge.childId);
        markDescendantsAsDaughterHidden(edge.childId, seen);
      }
    };

    const buildNode = (
      personId: string,
      depth: number,
      visited: Set<string>,
      incomingMarriageId: null | string = null,
      incomingMotherName: null | string = null,
    ): null | TraditionalTreeNode => {
      const person = personMap.get(personId);
      if (!person || visited.has(personId)) return null;

      const nextVisited = new Set(visited);
      nextVisited.add(personId);
      placedInTree.add(personId);

      const safePerson = sanitizeLivingPerson(person, canViewSensitive, false);
      const isDaughterLeaf = person.gender === Gender.FEMALE && !person.isPrimaryAncestor;
      const personMarriages = marriagesByPerson.get(personId) ?? [];
      const childEdges = childrenByParent.get(personId) ?? [];

      const uniqueRecordedChildIds = new Set(childEdges.map((e) => e.childId));
      const childrenByMarriage = new Map<string, string[]>();
      const resolvedMarriageByChild = new Map<string, null | string>();
      const unassignedChildIds: string[] = [];

      for (const edge of childEdges) {
        const resolvedMid = resolveChildMarriageForParent(personId, edge, personMarriages);
        if (!resolvedMarriageByChild.has(edge.childId) || resolvedMid) {
          resolvedMarriageByChild.set(edge.childId, resolvedMid);
        }
        if (resolvedMid) {
          const arr = childrenByMarriage.get(resolvedMid) ?? [];
          if (!arr.includes(edge.childId)) arr.push(edge.childId);
          childrenByMarriage.set(resolvedMid, arr);
        } else if (!unassignedChildIds.includes(edge.childId)) {
          unassignedChildIds.push(edge.childId);
        }
      }

      const spouseNameByMarriage = new Map<string, string>();
      const spouses: TreeSpouseView[] = personMarriages
        .filter((m) => {
          const rawSpouse = m.personAId === personId ? m.personB : m.personA;
          if (rawSpouse.deletedAt) return false;
          if (allPersonIds.has(rawSpouse.id) && !personMap.has(rawSpouse.id)) return false;
          placedInTree.add(rawSpouse.id);
          return true;
        })
        .map((m) => {
          const rawSpouse = m.personAId === personId ? m.personB : m.personA;
          const spouse = sanitizeLivingPerson(rawSpouse, canViewSensitive, false);
          const order = m.personAId === personId ? m.marriageOrderA : m.marriageOrderB;
          spouseNameByMarriage.set(m.id, spouse.fullName);
          return {
            marriageId: m.id,
            personId: spouse.id,
            marriageOrder: order,
            gender: spouse.gender,
            marriageStatus: m.status,
            fullName: spouse.fullName,
            birthYear: spouse.birthYear,
            deathYear: spouse.deathYear,
            commonName: spouse.commonName,
            livingStatus: spouse.livingStatus,
            childrenIds: childrenByMarriage.get(m.id) ?? [],
          };
        });

      const children: TraditionalTreeNode[] = [];
      if (isDaughterLeaf) {
        markDescendantsAsDaughterHidden(personId, new Set());
      } else if (depth < maxDepth) {
        const seenChild = new Set<string>();
        for (const edge of childEdges) {
          if (seenChild.has(edge.childId)) continue;
          seenChild.add(edge.childId);
          const mid = resolvedMarriageByChild.get(edge.childId) ?? null;
          const mName = mid ? (spouseNameByMarriage.get(mid) ?? null) : null;
          const childNode = buildNode(edge.childId, depth + 1, nextVisited, mid, mName);
          if (childNode) children.push(childNode);
        }
      }

      return {
        spouses,
        children,
        personId: person.id,
        gender: safePerson.gender,
        fullName: safePerson.fullName,
        motherName: incomingMotherName,
        avatarUrl: safePerson.avatarUrl,
        birthYear: safePerson.birthYear,
        deathYear: safePerson.deathYear,
        commonName: safePerson.commonName,
        parentMarriageId: incomingMarriageId,
        livingStatus: safePerson.livingStatus,
        generationIndex: person.generationIndex,
        isLeafInTraditionalView: isDaughterLeaf,
        birthOrderInFamily: person.birthOrderInFamily,
        verificationStatus: person.verificationStatus,
        recordedChildrenCount: uniqueRecordedChildIds.size,
        unassignedChildrenCount: unassignedChildIds.length,
      };
    };

    let rootIds: string[] = [];
    if (options?.rootPersonId) {
      if (!personMap.has(options.rootPersonId)) {
        throw new NotFoundException('Không tìm thấy tộc nhân gốc trong sổ gia phả này');
      }
      rootIds = [options.rootPersonId];
    } else {
      // Only treat primary ancestors as roots if they have no parent recorded.
      // When a new parent (e.g. "123") is linked above a primary ancestor,
      // the true root must be the topmost parent so spouses and edges render accurately.
      const primaryWithoutParent = visiblePersons
        .filter((p) => p.isPrimaryAncestor && !hasParentInRawSet.has(p.id))
        .map((p) => p.id);
      if (primaryWithoutParent.length) {
        rootIds = primaryWithoutParent;
      } else {
        const patrilinealRoots = visiblePersons
          .filter((p) => p.isPatrilineal && !hasParentInRawSet.has(p.id))
          .map((p) => p.id);
        rootIds = patrilinealRoots.length
          ? patrilinealRoots
          : visiblePersons.filter((p) => !hasParentInRawSet.has(p.id)).map((p) => p.id);
      }
    }

    const roots = rootIds
      .map((id) => buildNode(id, 0, new Set()))
      .filter((n): n is TraditionalTreeNode => n !== null);

    // Ensure any unplaced patrilineal member who has NO parent but DOES have
    // a marriage or children (e.g. linked above/beside a primary ancestor) is
    // promoted to a root so their spouse renders inside their card and children connect.
    if (!options?.rootPersonId) {
      for (const p of visiblePersons) {
        if (placedInTree.has(p.id) || hiddenUnderDaughterLeaf.has(p.id)) continue;
        if (!p.isPatrilineal || hasParentInRawSet.has(p.id)) continue;
        const hasMarriage = (marriagesByPerson.get(p.id)?.length ?? 0) > 0;
        const hasChild = (childrenByParent.get(p.id)?.length ?? 0) > 0;
        if (!hasMarriage && !hasChild) continue;
        const extraRoot = buildNode(p.id, 0, new Set());
        if (extraRoot) roots.push(extraRoot);
      }
    }

    // Collect members that exist in this genealogy but aren't placed in the tree
    // (excluding descendants intentionally tucked behind daughter leaf nodes).
    const unlinkedMembers: UnlinkedTreeMember[] = [];
    if (!options?.rootPersonId) {
      for (const p of visiblePersons) {
        if (placedInTree.has(p.id) || hiddenUnderDaughterLeaf.has(p.id)) continue;
        const safe = sanitizeLivingPerson(p, canViewSensitive, false);
        unlinkedMembers.push({
          personId: p.id,
          gender: safe.gender,
          fullName: safe.fullName,
          birthYear: safe.birthYear,
          deathYear: safe.deathYear,
          isPatrilineal: p.isPatrilineal,
          livingStatus: safe.livingStatus,
          generationIndex: p.generationIndex,
        });
      }
    }

    return {
      roots,
      genealogyId,
      unlinkedMembers,
      mode: 'TRADITIONAL',
      totalPersons: visiblePersons.length,
    };
  }
}
