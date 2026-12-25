import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';

import {
  Gender,
  ParentChildType,
  UserPersonLinkType,
  GenealogyVisibility,
} from '@/generated/prisma/client';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';
import { isVisibilityAllowed, sanitizeLivingPerson } from '@/common/utils/genealogy-privacy.util';

export interface MaternalGenealogyTarget {
  slug: string;
  genealogyId: string;
  connectorName: string;
  genealogyName: string;
  surname: null | string;
  connectorPersonId: string;
  visibility: GenealogyVisibility;
}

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
    private readonly rbacService: RbacService,
  ) {}

  private canManageGenealogies(userId: string): Promise<boolean> {
    return this.rbacService.hasAnyPermission(userId, [
      { action: 'update', resource: 'genealogies' },
      { action: 'delete', resource: 'genealogies' },
    ]);
  }

  private canViewSensitivePersons(userId: string): Promise<boolean> {
    return this.rbacService.hasAnyPermission(userId, [
      { action: 'update', resource: 'genealogies' },
      { action: 'update', resource: 'persons' },
      { action: 'delete', resource: 'persons' },
    ]);
  }

  /**
   * Pure graph algorithm computing which connector Person IDs inside `sourceGenealogyId`
   * belong to `selfPersonIds`'s TRUE maternal lineage (mother, paternal grandmother,
   * paternal great-grandmother, etc.) or own/descendant marriages.
   *
   * Multi-wife rule:
   * If Father X has wives Y (mother of Y1) and Z (mother of Z1, Z2):
   * - Y1's upward traversal from Y1 only accepts Y (via mother ParentChild edge or
   *   Father->Y1 edge's `marriageId` matching Marriage(X, Y)).
   * - Co-wife Z (and any co-wife of grandfather / great-grandfather at higher generations)
   *   is NEVER added to Y1's eligible connectors.
   */
  computeEligibleRelatedConnectors(
    selfPersonIds: string[],
    personsById: Map<string, { id: string; gender: Gender }>,
    parentChildEdges: Array<{
      childId: string;
      parentId: string;
      marriageId: null | string;
      relationType: ParentChildType;
    }>,
    marriages: Array<{
      id: string;
      personAId: string;
      personBId: string;
    }>,
  ): Set<string> {
    const eligible = new Set<string>(selfPersonIds);
    const marriageById = new Map(marriages.map((m) => [m.id, m]));
    const marriagesByPerson = new Map<string, typeof marriages>();
    for (const m of marriages) {
      const listA = marriagesByPerson.get(m.personAId) ?? [];
      listA.push(m);
      marriagesByPerson.set(m.personAId, listA);
      const listB = marriagesByPerson.get(m.personBId) ?? [];
      listB.push(m);
      marriagesByPerson.set(m.personBId, listB);
    }

    const parentEdgesByChild = new Map<string, typeof parentChildEdges>();
    const childEdgesByParent = new Map<string, typeof parentChildEdges>();
    for (const edge of parentChildEdges) {
      const pList = parentEdgesByChild.get(edge.childId) ?? [];
      pList.push(edge);
      parentEdgesByChild.set(edge.childId, pList);

      const cList = childEdgesByParent.get(edge.parentId) ?? [];
      cList.push(edge);
      childEdgesByParent.set(edge.parentId, cList);
    }

    // 1. Upward ancestor traversal: strictly follow true biological/adoptive parents & marriageId
    const visitedUp = new Set<string>();
    const upQueue = [...selfPersonIds];

    while (upQueue.length > 0) {
      const childId = upQueue.shift()!;
      if (visitedUp.has(childId)) continue;
      visitedUp.add(childId);

      const pEdges = parentEdgesByChild.get(childId) ?? [];
      const trueParentsForChild = new Set<string>();

      for (const edge of pEdges) {
        if (
          edge.relationType === ParentChildType.STEP_MOTHER ||
          edge.relationType === ParentChildType.STEP_FATHER
        ) {
          continue;
        }

        const parent = personsById.get(edge.parentId);
        const isMotherEdge =
          edge.relationType === ParentChildType.BIOLOGICAL_MOTHER ||
          edge.relationType === ParentChildType.ADOPTIVE_MOTHER ||
          (edge.relationType === ParentChildType.UNKNOWN_PARENT &&
            parent?.gender === Gender.FEMALE);

        const isFatherEdge =
          edge.relationType === ParentChildType.BIOLOGICAL_FATHER ||
          edge.relationType === ParentChildType.ADOPTIVE_FATHER ||
          (edge.relationType === ParentChildType.UNKNOWN_PARENT && parent?.gender === Gender.MALE);

        if (isMotherEdge) {
          eligible.add(edge.parentId);
          trueParentsForChild.add(edge.parentId);
        } else if (isFatherEdge) {
          trueParentsForChild.add(edge.parentId);
          if (edge.marriageId) {
            const marriage = marriageById.get(edge.marriageId);
            if (marriage) {
              const otherSpouseId =
                marriage.personAId === edge.parentId
                  ? marriage.personBId
                  : marriage.personBId === edge.parentId
                    ? marriage.personAId
                    : null;
              if (otherSpouseId) {
                eligible.add(otherSpouseId);
                trueParentsForChild.add(otherSpouseId);
              }
            }
          }
        }
      }

      for (const pid of trueParentsForChild) {
        if (!visitedUp.has(pid)) {
          upQueue.push(pid);
        }
      }
    }

    // 2. Own spouses & direct descendants' spouses (never touches ancestors' co-wives)
    const visitedDown = new Set<string>();
    const downQueue = [...selfPersonIds];
    while (downQueue.length > 0) {
      const currId = downQueue.shift()!;
      if (visitedDown.has(currId)) continue;
      visitedDown.add(currId);
      eligible.add(currId);

      for (const m of marriagesByPerson.get(currId) ?? []) {
        const spouseId = m.personAId === currId ? m.personBId : m.personAId;
        eligible.add(spouseId);
      }

      for (const cEdge of childEdgesByParent.get(currId) ?? []) {
        if (
          cEdge.relationType !== ParentChildType.STEP_FATHER &&
          cEdge.relationType !== ParentChildType.STEP_MOTHER &&
          !visitedDown.has(cEdge.childId)
        ) {
          downQueue.push(cEdge.childId);
        }
      }
    }

    return eligible;
  }

  /**
   * Resolves maternal/natal genealogy navigation targets from `sourceGenealogyId`:
   * - If caller has a verified `UserPerson(SELF)` link in `sourceGenealogyId`, strictly
   *   enforces the per-mother bloodline rule (`computeEligibleRelatedConnectors`) so co-wives
   *   are never suggested as the caller's maternal genealogy.
   * - Users with genealogy edit/manage RBAC permissions (`genealogies/update` | `genealogies/delete`)
   *   without a personal `SELF` link in `sourceGenealogyId` can inspect all linked clans.
   */
  async getAuthorizedMaternalTargetsMap(
    userId: string,
    sourceGenealogyId: string,
  ): Promise<Map<string, MaternalGenealogyTarget>> {
    const [canManage, sourceProfiles, selfLinks] = await Promise.all([
      this.canManageGenealogies(userId),
      this.prisma.genealogyPerson.findMany({
        where: { deletedAt: null, genealogyId: sourceGenealogyId },
        include: { person: { select: { id: true, gender: true, fullName: true } } },
      }),
      this.prisma.userPerson.findMany({
        select: { personId: true },
        where: { userId, linkType: UserPersonLinkType.SELF },
      }),
    ]);

    const personsById = new Map(sourceProfiles.map((gp) => [gp.personId, gp.person]));
    const selfIdsInSource = selfLinks.map((l) => l.personId).filter((pid) => personsById.has(pid));

    let eligibleConnectorIds: Set<string>;
    if (selfIdsInSource.length > 0) {
      const [pcEdges, marriages] = await Promise.all([
        this.prisma.parentChildRelationship.findMany({
          where: { deletedAt: null, genealogyId: sourceGenealogyId },
          select: { childId: true, parentId: true, marriageId: true, relationType: true },
        }),
        this.prisma.marriage.findMany({
          select: { id: true, personAId: true, personBId: true },
          where: { deletedAt: null, genealogyId: sourceGenealogyId },
        }),
      ]);
      eligibleConnectorIds = this.computeEligibleRelatedConnectors(
        selfIdsInSource,
        personsById,
        pcEdges,
        marriages,
      );
    } else if (canManage) {
      eligibleConnectorIds = new Set(personsById.keys());
    } else {
      return new Map();
    }

    if (eligibleConnectorIds.size === 0) {
      return new Map();
    }

    const canonicalConnectorByLookupId = new Map<string, string>();
    for (const id of eligibleConnectorIds) {
      canonicalConnectorByLookupId.set(id, id);
    }
    const confirmedLinks =
      (await this.prisma.personIdentityLink?.findMany({
        select: { sourcePersonId: true, targetPersonId: true },
        where: {
          status: 'CONFIRMED',
          OR: [
            { sourcePersonId: { in: [...eligibleConnectorIds] } },
            { targetPersonId: { in: [...eligibleConnectorIds] } },
          ],
        },
      })) ?? [];
    for (const link of confirmedLinks) {
      if (
        eligibleConnectorIds.has(link.sourcePersonId) &&
        !canonicalConnectorByLookupId.has(link.targetPersonId)
      ) {
        canonicalConnectorByLookupId.set(link.targetPersonId, link.sourcePersonId);
      } else if (
        eligibleConnectorIds.has(link.targetPersonId) &&
        !canonicalConnectorByLookupId.has(link.sourcePersonId)
      ) {
        canonicalConnectorByLookupId.set(link.sourcePersonId, link.targetPersonId);
      }
    }

    const externalProfiles = await this.prisma.genealogyPerson.findMany({
      include: {
        person: { select: { id: true, fullName: true } },
        genealogy: {
          select: { id: true, name: true, slug: true, surname: true, visibility: true },
        },
      },
      where: {
        deletedAt: null,
        isPatrilineal: true,
        genealogy: { deletedAt: null },
        genealogyId: { not: sourceGenealogyId },
        personId: { in: [...canonicalConnectorByLookupId.keys()] },
      },
    });

    const result = new Map<string, MaternalGenealogyTarget>();
    for (const ext of externalProfiles) {
      if (!isVisibilityAllowed(ext.privacyLevel, canManage)) continue;
      const sourceConnectorId = canonicalConnectorByLookupId.get(ext.personId) ?? ext.personId;
      if (result.has(sourceConnectorId)) continue;
      result.set(sourceConnectorId, {
        slug: ext.genealogy.slug,
        genealogyId: ext.genealogy.id,
        surname: ext.genealogy.surname,
        genealogyName: ext.genealogy.name,
        connectorName: ext.person.fullName,
        connectorPersonId: sourceConnectorId,
        visibility: ext.genealogy.visibility,
      });
    }

    return result;
  }

  async checkMaternalNavigation(
    userId: string,
    sourceGenealogyId: string,
    connectorPersonId: string,
  ): Promise<MaternalGenealogyTarget> {
    const map = await this.getAuthorizedMaternalTargetsMap(userId, sourceGenealogyId);
    const target = map.get(connectorPersonId);
    if (!target) {
      throw new ForbiddenException(
        'Bạn không có quyền điều hướng tới gia phả dòng họ qua cá nhân này',
      );
    }
    return target;
  }

  async listRelatedGenealogies(
    userId: string,
    sourceGenealogyId: string,
  ): Promise<MaternalGenealogyTarget[]> {
    const map = await this.getAuthorizedMaternalTargetsMap(userId, sourceGenealogyId);
    return [...map.values()];
  }

  /**
   * Traditional Family Tree (Patrilineal — Cây gia phả bên nội):
   * - Separates generations and branches.
   * - Sons are internal expandable nodes displaying all wives/marriages and children grouped per marriage.
   * - Daughters are visually marked as leaf nodes (`children: []`, `recordedChildrenCount` preserved)
   *   showing husband(s) if married and linking to full Person profile.
   * - Attaches `maternalGenealogy` ONLY to eligible mothers/grandmothers/wives.
   */
  async getTraditionalTree(
    userId: string,
    genealogyId: string,
    options?: { branchId?: string; maxDepth?: number; rootPersonId?: string },
  ) {
    const maxDepth = Math.min(Math.max(options?.maxDepth ?? 8, 1), 15);

    const [
      canManage,
      canViewSensitive,
      userPersonLinks,
      rawProfiles,
      parentChildren,
      marriages,
      maternalTargetsMap,
    ] = await Promise.all([
      this.canManageGenealogies(userId),
      this.canViewSensitivePersons(userId),
      this.prisma.userPerson?.findMany({
        where: { userId },
        select: { personId: true },
      }) ?? Promise.resolve([]),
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
      this.getAuthorizedMaternalTargetsMap(userId, genealogyId),
    ]);

    const directPersonIds = new Set(userPersonLinks.map((l) => l.personId));
    const profiles = rawProfiles.filter((gp) => isVisibilityAllowed(gp.privacyLevel, canManage));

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

      const safePerson = sanitizeLivingPerson(
        gp.person,
        canViewSensitive,
        directPersonIds.has(gp.personId),
      );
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
          if (rawProfileIds.has(rawSpouse.id) && !profileMap.has(rawSpouse.id)) return false;
          return true;
        })
        .map((m) => {
          const rawSpouse = m.personAId === personId ? m.personB : m.personA;
          const spouse = sanitizeLivingPerson(
            rawSpouse,
            canViewSensitive,
            directPersonIds.has(rawSpouse.id),
          );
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
   * Relationship Graph centered around a person (or across all genealogies).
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
    const [canManage, canViewSensitive, userPersonLinks, centerPerson, allGenealogies] =
      await Promise.all([
        this.canManageGenealogies(userId),
        this.canViewSensitivePersons(userId),
        this.prisma.userPerson?.findMany({
          where: { userId },
          select: { personId: true },
        }) ?? Promise.resolve([]),
        this.prisma.person.findFirst({
          select: { id: true },
          where: { deletedAt: null, id: centerPersonId },
        }),
        this.prisma.genealogy.findMany({
          select: { id: true },
          where: { deletedAt: null },
        }),
      ]);

    if (!centerPerson) {
      throw new NotFoundException('Center person not found');
    }

    const directPersonIds = new Set(userPersonLinks.map((l) => l.personId));
    const allIds = allGenealogies.map((g) => g.id);
    const scopeIds = options?.includeCrossGenealogy
      ? allIds
      : options?.genealogyId
        ? allIds.includes(options.genealogyId)
          ? [options.genealogyId]
          : []
        : allIds;

    if (!scopeIds.length) {
      return { edges: [], nodes: [], centerPersonId };
    }

    // Ensure center person is not restricted to PRIVATE / ADMIN_ONLY profiles when caller is read-only
    if (!canManage && !directPersonIds.has(centerPersonId)) {
      const centerProfiles = await this.prisma.genealogyPerson.findMany({
        select: { privacyLevel: true },
        where: { deletedAt: null, personId: centerPersonId },
      });
      if (
        centerProfiles.length > 0 &&
        !centerProfiles.some((gp) => isVisibilityAllowed(gp.privacyLevel, canManage))
      ) {
        throw new ForbiddenException('Insufficient permissions for the center person');
      }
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
        select: { personId: true, privacyLevel: true },
        where: {
          deletedAt: null,
          genealogyId: { in: scopeIds },
          personId: { in: [...visited] },
        },
      }),
    ]);

    const visiblePersonIds = new Set<string>([centerPersonId]);
    for (const gp of gpProfiles) {
      if (isVisibilityAllowed(gp.privacyLevel, canManage)) {
        visiblePersonIds.add(gp.personId);
      }
    }

    const filteredNodes = nodeRecords
      .filter((n) => visiblePersonIds.has(n.id))
      .map((n) => sanitizeLivingPerson(n, canViewSensitive, directPersonIds.has(n.id)));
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
