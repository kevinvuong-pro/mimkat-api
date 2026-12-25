import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';

import {
  ScopedAuthorizationService,
  type MaternalGenealogyTarget,
} from '@/scoped-authz/scoped-authorization.service';
import { PrismaService } from '@/prisma/prisma.service';
import { Gender, ParentChildType } from '@/generated/prisma/client';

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
  maternalGenealogy: null | MaternalGenealogyTarget;
}

export interface TraditionalTreeNode {
  gender: Gender;
  fullName: string;
  personId: string;
  livingStatus: string;
  branchId: null | string;
  avatarUrl: null | string;
  birthYear: null | number;
  deathYear: null | number;
  branchName: null | string;
  branchRole: null | string;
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
  maternalGenealogy: null | MaternalGenealogyTarget;
}

@Injectable()
export class TreeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scopedAuthz: ScopedAuthorizationService,
  ) {}

  async checkMaternalNavigation(
    userId: string,
    sourceGenealogyId: string,
    connectorPersonId: string,
  ): Promise<MaternalGenealogyTarget> {
    return this.scopedAuthz.checkMaternalGenealogyNavigation(
      userId,
      sourceGenealogyId,
      connectorPersonId,
    );
  }

  async listRelatedGenealogies(
    userId: string,
    sourceGenealogyId: string,
  ): Promise<MaternalGenealogyTarget[]> {
    const map = await this.scopedAuthz.getAuthorizedMaternalTargetsMap(userId, sourceGenealogyId);
    return [...map.values()];
  }

  /**
   * Traditional Family Tree (Patrilineal — Cây gia phả bên nội):
   * - Separates generations and branches.
   * - Sons are internal expandable nodes displaying all wives/marriages and children grouped per marriage.
   * - Daughters are visually marked as leaf nodes (`children: []`, `recordedChildrenCount` preserved)
   *   showing husband(s) if married and linking to full Person profile.
   * - Attaches `maternalGenealogy` ONLY to eligible mothers/grandmothers/wives the caller is authorized to open.
   */
  async getTraditionalTree(
    userId: string,
    genealogyId: string,
    options?: { branchId?: string; maxDepth?: number; rootPersonId?: string },
  ) {
    const accessLevel = await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    const maxDepth = Math.min(Math.max(options?.maxDepth ?? 8, 1), 15);

    const [rawProfiles, parentChildren, marriages, maternalTargetsMap] = await Promise.all([
      this.prisma.genealogyPerson.findMany({
        include: {
          person: true,
          branch: { select: { id: true, name: true } },
        },
        where: {
          genealogyId,
          deletedAt: null,
          ...(options?.branchId ? { branchId: options.branchId } : {}),
        },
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
      this.scopedAuthz.getAuthorizedMaternalTargetsMap(userId, genealogyId),
    ]);

    const profiles = rawProfiles.filter((gp) =>
      this.scopedAuthz.isProfileVisibleForAccessLevel(gp.privacyLevel, accessLevel),
    );

    const rawProfileIds = new Set(rawProfiles.map((p) => p.personId));
    const profileMap = new Map(profiles.map((p) => [p.personId, p]));
    const childrenByParent = new Map<string, typeof parentChildren>();
    const parentsByChild = new Map<string, typeof parentChildren>();
    const hasParentInSet = new Set<string>();

    for (const rel of parentChildren) {
      if (!profileMap.has(rel.parentId) || !profileMap.has(rel.childId)) continue;
      hasParentInSet.add(rel.childId);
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

      // Fallback: check if child also has a biological/adoptive parent edge to one of `parentId`'s spouses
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

    const buildNode = (
      personId: string,
      depth: number,
      visited: Set<string>,
      incomingMarriageId: null | string = null,
      incomingMotherName: null | string = null,
    ): null | TraditionalTreeNode => {
      const gp = profileMap.get(personId);
      if (!gp || visited.has(personId)) return null;

      const nextVisited = new Set(visited);
      nextVisited.add(personId);

      const safePerson = this.scopedAuthz.sanitizePersonForAccessLevel(gp.person, accessLevel);
      const isDaughterLeaf = gp.person.gender === Gender.FEMALE && !gp.isPrimaryAncestor;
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
          // If spouse has a GenealogyPerson profile in this genealogy, respect its visibility;
          // if they were soft-deleted from this genealogy or marked hidden, exclude them.
          if (rawProfileIds.has(rawSpouse.id) && !profileMap.has(rawSpouse.id)) return false;
          return true;
        })
        .map((m) => {
          const rawSpouse = m.personAId === personId ? m.personB : m.personA;
          const spouse = this.scopedAuthz.sanitizePersonForAccessLevel(rawSpouse, accessLevel);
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
            maternalGenealogy: maternalTargetsMap.get(spouse.id) ?? null,
          };
        });

      const children: TraditionalTreeNode[] = [];
      if (!isDaughterLeaf && depth < maxDepth) {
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
        branchId: gp.branchId,
        personId: gp.personId,
        branchRole: gp.branchRole,
        gender: safePerson.gender,
        motherName: incomingMotherName,
        avatarUrl: safePerson.avatarUrl,
        birthYear: safePerson.birthYear,
        deathYear: safePerson.deathYear,
        commonName: safePerson.commonName,
        branchName: gp.branch?.name ?? null,
        generationIndex: gp.generationIndex,
        parentMarriageId: incomingMarriageId,
        livingStatus: safePerson.livingStatus,
        isLeafInTraditionalView: isDaughterLeaf,
        birthOrderInFamily: gp.birthOrderInFamily,
        verificationStatus: gp.verificationStatus,
        fullName: gp.localName || safePerson.fullName,
        recordedChildrenCount: uniqueRecordedChildIds.size,
        unassignedChildrenCount: unassignedChildIds.length,
        maternalGenealogy: maternalTargetsMap.get(gp.personId) ?? null,
      };
    };

    let rootIds: string[] = [];
    if (options?.rootPersonId) {
      if (!profileMap.has(options.rootPersonId)) {
        throw new NotFoundException('Root person not found in this genealogy');
      }
      rootIds = [options.rootPersonId];
    } else {
      const primary = profiles.filter((p) => p.isPrimaryAncestor).map((p) => p.personId);
      if (primary.length) {
        rootIds = primary;
      } else {
        // Exclude married-in non-patrilineal spouses (dâu/rể) from becoming standalone root nodes
        const patrilinealRoots = profiles
          .filter((p) => p.isPatrilineal && !hasParentInSet.has(p.personId))
          .map((p) => p.personId);
        rootIds = patrilinealRoots.length
          ? patrilinealRoots
          : profiles.filter((p) => !hasParentInSet.has(p.personId)).map((p) => p.personId);
      }
    }

    const roots = rootIds
      .map((id) => buildNode(id, 0, new Set()))
      .filter((n): n is TraditionalTreeNode => n !== null);

    return {
      roots,
      genealogyId,
      mode: 'TRADITIONAL',
      totalPersons: profiles.length,
    };
  }

  /**
   * Relationship Graph centered around a person (or entire accessible genealogy).
   * Unlike Traditional Tree, daughters are expanded fully and cross-genealogy edges
   * are included ONLY for genealogies the user is allowed to read.
   */
  async getRelationshipGraph(
    userId: string,
    centerPersonId: string,
    options?: {
      depth?: number;
      genealogyId?: string;
      relationKinds?: string[];
      includeCrossGenealogy?: boolean;
    },
  ) {
    const readableIds = await this.scopedAuthz.getReadableGenealogyIds(userId);
    const scopeIds = options?.includeCrossGenealogy
      ? readableIds
      : options?.genealogyId
        ? readableIds.includes(options.genealogyId)
          ? [options.genealogyId]
          : []
        : readableIds;

    if (!scopeIds.length) {
      return { edges: [], nodes: [], centerPersonId };
    }

    // Prevent IDOR: ensure caller is authorized to view the center person
    const canViewCenter = await this.scopedAuthz.canAccessPerson(userId, centerPersonId);
    if (!canViewCenter) {
      throw new ForbiddenException('Insufficient permissions for the center person');
    }

    const maxDepth = Math.min(Math.max(options?.depth ?? 2, 1), 5);
    const kinds = new Set(options?.relationKinds ?? ['PARENT_CHILD', 'MARRIAGE', 'SIBLING']);

    const visited = new Set<string>([centerPersonId]);
    let frontier = [centerPersonId];
    const edges: Array<{
      id: string;
      kind: string;
      label: string;
      source: string;
      status: string;
      target: string;
      genealogyId: string;
    }> = [];
    const seenEdgeIds = new Set<string>();

    for (let d = 0; d < maxDepth && frontier.length > 0; d++) {
      const nextFrontier = new Set<string>();

      const [pc, m, sib] = await Promise.all([
        kinds.has('PARENT_CHILD')
          ? this.prisma.parentChildRelationship.findMany({
              where: {
                deletedAt: null,
                genealogyId: { in: scopeIds },
                OR: [{ parentId: { in: frontier } }, { childId: { in: frontier } }],
              },
            })
          : [],
        kinds.has('MARRIAGE')
          ? this.prisma.marriage.findMany({
              where: {
                deletedAt: null,
                genealogyId: { in: scopeIds },
                OR: [{ personAId: { in: frontier } }, { personBId: { in: frontier } }],
              },
            })
          : [],
        kinds.has('SIBLING')
          ? this.prisma.siblingRelationship.findMany({
              where: {
                deletedAt: null,
                genealogyId: { in: scopeIds },
                OR: [{ personAId: { in: frontier } }, { personBId: { in: frontier } }],
              },
            })
          : [],
      ]);

      for (const e of pc) {
        if (!seenEdgeIds.has(e.id)) {
          seenEdgeIds.add(e.id);
          edges.push({
            id: e.id,
            status: e.status,
            target: e.childId,
            source: e.parentId,
            kind: 'PARENT_CHILD',
            label: e.relationType,
            genealogyId: e.genealogyId,
          });
        }
        if (!visited.has(e.parentId)) nextFrontier.add(e.parentId);
        if (!visited.has(e.childId)) nextFrontier.add(e.childId);
      }

      for (const e of m) {
        if (!seenEdgeIds.has(e.id)) {
          seenEdgeIds.add(e.id);
          edges.push({
            id: e.id,
            label: e.status,
            kind: 'MARRIAGE',
            source: e.personAId,
            target: e.personBId,
            genealogyId: e.genealogyId,
            status: e.verificationStatus,
          });
        }
        if (!visited.has(e.personAId)) nextFrontier.add(e.personAId);
        if (!visited.has(e.personBId)) nextFrontier.add(e.personBId);
      }

      for (const e of sib) {
        if (!seenEdgeIds.has(e.id)) {
          seenEdgeIds.add(e.id);
          edges.push({
            id: e.id,
            kind: 'SIBLING',
            status: e.status,
            source: e.personAId,
            target: e.personBId,
            label: e.siblingType,
            genealogyId: e.genealogyId,
          });
        }
        if (!visited.has(e.personAId)) nextFrontier.add(e.personAId);
        if (!visited.has(e.personBId)) nextFrontier.add(e.personBId);
      }

      frontier = [...nextFrontier];
      for (const id of frontier) visited.add(id);
    }

    const [nodeRecords, gpProfiles] = await Promise.all([
      this.prisma.person.findMany({
        where: { deletedAt: null, id: { in: [...visited] } },
        select: {
          id: true,
          gender: true,
          fullName: true,
          avatarUrl: true,
          birthYear: true,
          deathYear: true,
          commonName: true,
          livingStatus: true,
          verificationStatus: true,
        },
      }),
      this.prisma.genealogyPerson.findMany({
        select: { personId: true, genealogyId: true, privacyLevel: true },
        where: {
          deletedAt: null,
          genealogyId: { in: scopeIds },
          personId: { in: [...visited] },
        },
      }),
    ]);

    const accessLevelByGenealogy = new Map<
      string,
      Awaited<ReturnType<ScopedAuthorizationService['getGenealogyAccessLevel']>>
    >();
    await Promise.all(
      scopeIds.map(async (gid) => {
        accessLevelByGenealogy.set(
          gid,
          await this.scopedAuthz.getGenealogyAccessLevel(userId, gid),
        );
      }),
    );

    const bestAccessByPersonId = new Map<
      string,
      Awaited<ReturnType<ScopedAuthorizationService['getGenealogyAccessLevel']>>
    >();
    const accessRank: Record<string, number> = {
      NONE: 0,
      VIEW: 1,
      ADMIN: 4,
      EDITOR: 3,
      PROPOSE: 2,
    };
    const visiblePersonIds = new Set<string>([centerPersonId]);
    for (const gp of gpProfiles) {
      const level = accessLevelByGenealogy.get(gp.genealogyId) ?? 'NONE';
      if (this.scopedAuthz.isProfileVisibleForAccessLevel(gp.privacyLevel, level)) {
        visiblePersonIds.add(gp.personId);
        const prev = bestAccessByPersonId.get(gp.personId) ?? 'NONE';
        if ((accessRank[level] ?? 0) > (accessRank[prev] ?? 0)) {
          bestAccessByPersonId.set(gp.personId, level);
        }
      }
    }

    const filteredNodes = nodeRecords
      .filter((n) => visiblePersonIds.has(n.id))
      .map((n) =>
        this.scopedAuthz.sanitizePersonForAccessLevel(n, bestAccessByPersonId.get(n.id) ?? 'VIEW'),
      );
    const filteredEdges = edges.filter(
      (e) => visiblePersonIds.has(e.source) && visiblePersonIds.has(e.target),
    );

    return {
      centerPersonId,
      edges: filteredEdges,
      nodes: filteredNodes,
    };
  }
}
