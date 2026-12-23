import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';

import { Gender } from '@/generated/prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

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
  spouses: TreeSpouseView[];
  verificationStatus: string;
  generationIndex: null | number;
  children: TraditionalTreeNode[];
  unassignedChildrenCount: number;
  /** In traditional patrilineal view, daughters are leaf nodes visually while keeping full data in DB */
  isLeafInTraditionalView: boolean;
  birthOrderInFamily: null | number;
}

@Injectable()
export class TreeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scopedAuthz: ScopedAuthorizationService,
  ) {}

  /**
   * Traditional Family Tree:
   * - Separates generations and branches.
   * - Sons are internal expandable nodes displaying all wives/marriages and children per marriage.
   * - Daughters are visually marked as leaf nodes (their Person & relations remain intact in DB & Graph view).
   */
  async getTraditionalTree(
    userId: string,
    genealogyId: string,
    options?: { branchId?: string; maxDepth?: number; rootPersonId?: string },
  ) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    const maxDepth = Math.min(Math.max(options?.maxDepth ?? 8, 1), 15);

    const [profiles, parentChildren, marriages] = await Promise.all([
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

    const profileMap = new Map(profiles.map((p) => [p.personId, p]));
    const childrenByParent = new Map<string, typeof parentChildren>();
    const hasParentInSet = new Set<string>();

    for (const rel of parentChildren) {
      if (!profileMap.has(rel.parentId) || !profileMap.has(rel.childId)) continue;
      hasParentInSet.add(rel.childId);
      const list = childrenByParent.get(rel.parentId) ?? [];
      list.push(rel);
      childrenByParent.set(rel.parentId, list);
    }

    const marriagesByPerson = new Map<string, typeof marriages>();
    for (const m of marriages) {
      const listA = marriagesByPerson.get(m.personAId) ?? [];
      listA.push(m);
      marriagesByPerson.set(m.personAId, listA);

      const listB = marriagesByPerson.get(m.personBId) ?? [];
      listB.push(m);
      marriagesByPerson.set(m.personBId, listB);
    }

    const buildNode = (
      personId: string,
      depth: number,
      visited: Set<string>,
    ): null | TraditionalTreeNode => {
      const gp = profileMap.get(personId);
      if (!gp || visited.has(personId)) return null;

      const nextVisited = new Set(visited);
      nextVisited.add(personId);

      const isDaughterLeaf = gp.person.gender === Gender.FEMALE;
      const personMarriages = marriagesByPerson.get(personId) ?? [];
      const childEdges = childrenByParent.get(personId) ?? [];

      const childrenByMarriage = new Map<string, string[]>();
      const unassignedChildIds: string[] = [];
      for (const edge of childEdges) {
        if (edge.marriageId) {
          const arr = childrenByMarriage.get(edge.marriageId) ?? [];
          if (!arr.includes(edge.childId)) arr.push(edge.childId);
          childrenByMarriage.set(edge.marriageId, arr);
        } else if (!unassignedChildIds.includes(edge.childId)) {
          unassignedChildIds.push(edge.childId);
        }
      }

      const spouses: TreeSpouseView[] = personMarriages.map((m) => {
        const spouse = m.personAId === personId ? m.personB : m.personA;
        const order = m.personAId === personId ? m.marriageOrderA : m.marriageOrderB;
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
          const childNode = buildNode(edge.childId, depth + 1, nextVisited);
          if (childNode) children.push(childNode);
        }
      }

      return {
        spouses,
        children,
        branchId: gp.branchId,
        personId: gp.personId,
        gender: gp.person.gender,
        branchRole: gp.branchRole,
        avatarUrl: gp.person.avatarUrl,
        birthYear: gp.person.birthYear,
        deathYear: gp.person.deathYear,
        commonName: gp.person.commonName,
        branchName: gp.branch?.name ?? null,
        generationIndex: gp.generationIndex,
        livingStatus: gp.person.livingStatus,
        isLeafInTraditionalView: isDaughterLeaf,
        birthOrderInFamily: gp.birthOrderInFamily,
        verificationStatus: gp.verificationStatus,
        fullName: gp.localName || gp.person.fullName,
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
      rootIds = primary.length
        ? primary
        : profiles.filter((p) => !hasParentInSet.has(p.personId)).map((p) => p.personId);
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

    const nodeRecords = await this.prisma.person.findMany({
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
    });

    return {
      edges,
      centerPersonId,
      nodes: nodeRecords,
    };
  }
}
