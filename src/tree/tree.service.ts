import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';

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
   * - Separates generations and branches.
   * - Sons are internal expandable nodes displaying all wives/marriages and children grouped per marriage.
   * - Daughters are visually marked as leaf nodes (`children: []`, `recordedChildrenCount` preserved)
   *   showing husband(s) if married and linking to full Person profile.
   */
  async getTraditionalTree(
    userId: string,
    genealogyId: string,
    options?: { branchId?: string; maxDepth?: number; rootPersonId?: string },
  ) {
    const membership = await this.membershipsService.assertCanReadGenealogy(userId, genealogyId);
    const canManage =
      membership.role === MembershipRole.GENEALOGY_ADMIN ||
      membership.role === MembershipRole.BRANCH_ADMIN;
    const canViewSensitive = canManage;
    const maxDepth = Math.min(Math.max(options?.maxDepth ?? 8, 1), 15);

    const [rawProfiles, parentChildren, marriages] = await Promise.all([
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
    ]);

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

      const safePerson = sanitizeLivingPerson(gp.person, canViewSensitive, false);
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
   * Relationship Graph centered around a person within authorized genealogies only.
   */
  async getRelationshipGraph(
    userId: string,
    centerPersonId: string,
    options?: {
      depth?: number;
      genealogyId?: string;
      relationKinds?: string[];
    },
  ) {
    const accessibleIds = await this.membershipsService.getAccessibleGenealogyIds(userId);
    if (accessibleIds.length === 0) {
      throw new ForbiddenException('Bạn chưa tham gia dòng họ nào để xem sơ đồ quan hệ');
    }

    let scopeIds: string[];
    if (options?.genealogyId) {
      await this.membershipsService.assertCanReadGenealogy(userId, options.genealogyId);
      scopeIds = [options.genealogyId];
    } else {
      scopeIds = accessibleIds;
    }

    const centerPerson = await this.prisma.person.findFirst({
      select: { id: true },
      where: {
        deletedAt: null,
        id: centerPersonId,
        genealogyProfiles: {
          some: { deletedAt: null, genealogyId: { in: scopeIds } },
        },
      },
    });
    if (!centerPerson) {
      throw new NotFoundException('Không tìm thấy thành viên trong phạm vi dòng họ được phép xem');
    }

    let canManage = false;
    if (options?.genealogyId) {
      canManage = await this.membershipsService.canManageAnyInGenealogy(
        userId,
        options.genealogyId,
      );
    } else {
      const checks = await Promise.all(
        scopeIds.map((gid) => this.membershipsService.canManageAnyInGenealogy(userId, gid)),
      );
      canManage = checks.some(Boolean);
    }
    const canViewSensitive = canManage;

    if (!canManage) {
      const centerProfiles = await this.prisma.genealogyPerson.findMany({
        select: { privacyLevel: true },
        where: { deletedAt: null, personId: centerPersonId, genealogyId: { in: scopeIds } },
      });
      if (
        centerProfiles.length > 0 &&
        !centerProfiles.some((gp) => isVisibilityAllowed(gp.privacyLevel, false))
      ) {
        throw new ForbiddenException('Bạn không có quyền xem sơ đồ quan hệ của thành viên này');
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
      .map((n) => sanitizeLivingPerson(n, canViewSensitive, false));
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
