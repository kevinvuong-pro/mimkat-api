import { Injectable, ForbiddenException } from '@nestjs/common';

import {
  Gender,
  LivingStatus,
  MediaVisibility,
  ParentChildType,
  UserPersonLinkType,
  GenealogyMemberRole,
  GenealogyVisibility,
  CrossGenealogyAccessLevel,
} from '@/generated/prisma/client';
import { RbacService } from '@/rbac/rbac.service';
import { PrismaService } from '@/prisma/prisma.service';

export type EffectiveAccessLevel = 'NONE' | 'VIEW' | 'ADMIN' | 'EDITOR' | 'PROPOSE';

export interface MaternalGenealogyTarget {
  slug: string;
  genealogyId: string;
  connectorName: string;
  genealogyName: string;
  surname: null | string;
  connectorPersonId: string;
  visibility: GenealogyVisibility;
  accessLevel: Exclude<EffectiveAccessLevel, 'NONE'>;
}

const ACCESS_RANK: Record<EffectiveAccessLevel, number> = {
  NONE: 0,
  VIEW: 1,
  ADMIN: 4,
  EDITOR: 3,
  PROPOSE: 2,
};

/**
 * Genealogy-level baseline access for each membership role.
 * IMPORTANT: BRANCH_ADMIN only gets PROPOSE at the genealogy root;
 * EDITOR rights for BRANCH_ADMIN apply strictly within their assigned branch(es) via BranchAccess.
 */
const MEMBER_ROLE_TO_LEVEL: Record<GenealogyMemberRole, EffectiveAccessLevel> = {
  GUEST: 'VIEW',
  EDITOR: 'EDITOR',
  MEMBER: 'PROPOSE',
  BRANCH_ADMIN: 'PROPOSE',
  GENEALOGY_ADMIN: 'ADMIN',
};

const GRANT_TO_LEVEL: Record<CrossGenealogyAccessLevel, EffectiveAccessLevel> = {
  VIEW: 'VIEW',
  ADMIN: 'ADMIN',
  EDITOR: 'EDITOR',
  PROPOSE: 'PROPOSE',
};

@Injectable()
export class ScopedAuthorizationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
  ) {}

  async isSystemAdmin(userId: string): Promise<boolean> {
    return this.rbacService.hasPermission(userId, '*', '*');
  }

  async getGenealogyAccessLevel(
    userId: string,
    genealogyId: string,
  ): Promise<EffectiveAccessLevel> {
    if (await this.isSystemAdmin(userId)) {
      return 'ADMIN';
    }

    const now = new Date();
    const [genealogy, member, grant] = await Promise.all([
      this.prisma.genealogy.findFirst({
        where: { deletedAt: null, id: genealogyId },
        select: { id: true, visibility: true, createdById: true },
      }),
      this.prisma.genealogyMember.findUnique({
        select: { role: true },
        where: { genealogyId_userId: { userId, genealogyId } },
      }),
      this.prisma.genealogyAccess.findUnique({
        select: { expiresAt: true, accessLevel: true },
        where: { genealogyId_userId: { userId, genealogyId } },
      }),
    ]);

    if (!genealogy) return 'NONE';
    if (genealogy.createdById === userId) return 'ADMIN';

    let level: EffectiveAccessLevel =
      genealogy.visibility === GenealogyVisibility.PUBLIC ? 'VIEW' : 'NONE';

    if (member) {
      const memberLevel = MEMBER_ROLE_TO_LEVEL[member.role];
      if (ACCESS_RANK[memberLevel] > ACCESS_RANK[level]) level = memberLevel;
    }

    if (grant && (!grant.expiresAt || grant.expiresAt > now)) {
      const grantLevel = GRANT_TO_LEVEL[grant.accessLevel];
      if (ACCESS_RANK[grantLevel] > ACCESS_RANK[level]) level = grantLevel;
    }

    return level;
  }

  async assertGenealogyAccess(
    userId: string,
    genealogyId: string,
    required: Exclude<EffectiveAccessLevel, 'NONE'>,
  ): Promise<EffectiveAccessLevel> {
    const level = await this.getGenealogyAccessLevel(userId, genealogyId);
    if (ACCESS_RANK[level] < ACCESS_RANK[required]) {
      throw new ForbiddenException('Insufficient permissions for this genealogy');
    }
    return level;
  }

  /**
   * Resolves all branch IDs inside `genealogyId` where `userId` has at least `minLevel`
   * (EDITOR or ADMIN), including descendant sub-branches of any granted parent branch.
   */
  async getEditableBranchIds(
    userId: string,
    genealogyId: string,
    minLevel: 'ADMIN' | 'EDITOR' = 'EDITOR',
  ): Promise<Set<string>> {
    const genealogyLevel = await this.getGenealogyAccessLevel(userId, genealogyId);
    const branches = await this.prisma.branch.findMany({
      where: { genealogyId, deletedAt: null },
      select: { id: true, parentBranchId: true },
    });

    if (ACCESS_RANK[genealogyLevel] >= ACCESS_RANK[minLevel]) {
      return new Set(branches.map((b) => b.id));
    }

    const allowedLevels =
      minLevel === 'ADMIN'
        ? [CrossGenealogyAccessLevel.ADMIN]
        : [CrossGenealogyAccessLevel.EDITOR, CrossGenealogyAccessLevel.ADMIN];

    const grants = await this.prisma.branchAccess.findMany({
      select: { branchId: true },
      where: {
        userId,
        accessLevel: { in: allowedLevels },
        branch: { genealogyId, deletedAt: null },
      },
    });

    if (!grants.length) return new Set();

    const childrenByParent = new Map<string, string[]>();
    for (const b of branches) {
      if (!b.parentBranchId) continue;
      const list = childrenByParent.get(b.parentBranchId) ?? [];
      list.push(b.id);
      childrenByParent.set(b.parentBranchId, list);
    }

    const result = new Set<string>();
    const queue = grants.map((g) => g.branchId);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (result.has(curr)) continue;
      result.add(curr);
      for (const childId of childrenByParent.get(curr) ?? []) {
        if (!result.has(childId)) queue.push(childId);
      }
    }

    return result;
  }

  async getBranchAccessLevel(userId: string, branchId: string): Promise<EffectiveAccessLevel> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, deletedAt: null },
      select: { id: true, genealogyId: true, parentBranchId: true },
    });
    if (!branch) return 'NONE';

    const genealogyLevel = await this.getGenealogyAccessLevel(userId, branch.genealogyId);
    if (genealogyLevel === 'ADMIN') return 'ADMIN';

    // Walk up ancestor branches to inherit BranchAccess grants on parent branches
    const allBranches = await this.prisma.branch.findMany({
      select: { id: true, parentBranchId: true },
      where: { deletedAt: null, genealogyId: branch.genealogyId },
    });
    const parentMap = new Map(allBranches.map((b) => [b.id, b.parentBranchId]));
    const chainIds: string[] = [];
    let cursor: null | string | undefined = branchId;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      chainIds.push(cursor);
      cursor = parentMap.get(cursor);
    }

    const branchGrants = await this.prisma.branchAccess.findMany({
      select: { accessLevel: true },
      where: { userId, branchId: { in: chainIds } },
    });

    let best: EffectiveAccessLevel = genealogyLevel;
    for (const g of branchGrants) {
      const grantLevel = GRANT_TO_LEVEL[g.accessLevel];
      if (ACCESS_RANK[grantLevel] > ACCESS_RANK[best]) best = grantLevel;
    }
    return best;
  }

  async assertBranchOrGenealogyEditAccess(
    userId: string,
    genealogyId: string,
    branchId?: null | string,
    required: 'ADMIN' | 'EDITOR' = 'EDITOR',
  ): Promise<EffectiveAccessLevel> {
    const genealogyLevel = await this.getGenealogyAccessLevel(userId, genealogyId);
    if (ACCESS_RANK[genealogyLevel] >= ACCESS_RANK[required]) {
      return genealogyLevel;
    }

    if (branchId) {
      const branch = await this.prisma.branch.findFirst({
        select: { genealogyId: true },
        where: { id: branchId, deletedAt: null },
      });
      if (!branch || branch.genealogyId !== genealogyId) {
        throw new ForbiddenException('Branch does not belong to this genealogy');
      }
      const branchLevel = await this.getBranchAccessLevel(userId, branchId);
      if (ACCESS_RANK[branchLevel] >= ACCESS_RANK[required]) {
        return branchLevel;
      }
    }

    throw new ForbiddenException(
      branchId
        ? 'Insufficient permissions for this branch'
        : 'Insufficient permissions for this genealogy',
    );
  }

  /**
   * Verifies that the caller can edit all specified persons within `genealogyId`.
   * - System Admin / Genealogy Admin / Genealogy-level Editor: allowed for all persons in genealogy.
   * - Branch Admin: allowed ONLY if every person belongs to an editable branch assigned to them.
   */
  async assertPersonsInEditableScope(
    userId: string,
    genealogyId: string,
    personIds: string[],
  ): Promise<void> {
    const genealogyLevel = await this.getGenealogyAccessLevel(userId, genealogyId);
    if (ACCESS_RANK[genealogyLevel] >= ACCESS_RANK.EDITOR) {
      return;
    }

    const editableBranches = await this.getEditableBranchIds(userId, genealogyId, 'EDITOR');
    if (editableBranches.size === 0) {
      throw new ForbiddenException('Insufficient permissions for this genealogy');
    }

    const uniqueIds = [...new Set(personIds)];
    const profiles = await this.prisma.genealogyPerson.findMany({
      select: { branchId: true, personId: true },
      where: {
        genealogyId,
        deletedAt: null,
        personId: { in: uniqueIds },
      },
    });

    if (profiles.length !== uniqueIds.length) {
      throw new ForbiddenException('Target person is outside your assigned branch scope');
    }

    const allInBranch = profiles.every((p) => p.branchId && editableBranches.has(p.branchId));
    if (!allInBranch) {
      throw new ForbiddenException(
        'Branch Admin cannot modify persons or relationships outside their assigned branch',
      );
    }
  }

  /**
   * Returns all genealogy IDs the user is allowed to READ (used to strictly
   * filter Kinship Engine graph traversals and prevent cross-genealogy leaks).
   */
  async getReadableGenealogyIds(userId: string): Promise<string[]> {
    if (await this.isSystemAdmin(userId)) {
      const all = await this.prisma.genealogy.findMany({
        select: { id: true },
        where: { deletedAt: null },
      });
      return all.map((g) => g.id);
    }

    const now = new Date();
    const [created, memberOf, granted, publicList] = await Promise.all([
      this.prisma.genealogy.findMany({
        select: { id: true },
        where: { deletedAt: null, createdById: userId },
      }),
      this.prisma.genealogyMember.findMany({
        select: { genealogyId: true },
        where: { userId, genealogy: { deletedAt: null } },
      }),
      this.prisma.genealogyAccess.findMany({
        select: { genealogyId: true },
        where: {
          userId,
          genealogy: { deletedAt: null },
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      }),
      this.prisma.genealogy.findMany({
        select: { id: true },
        where: { deletedAt: null, visibility: GenealogyVisibility.PUBLIC },
      }),
    ]);

    return [
      ...new Set([
        ...created.map((g) => g.id),
        ...memberOf.map((m) => m.genealogyId),
        ...granted.map((g) => g.genealogyId),
        ...publicList.map((g) => g.id),
      ]),
    ];
  }

  /**
   * Returns genealogy IDs where the user holds full GENEALOGY_ADMIN privileges.
   * Does NOT include BRANCH_ADMIN (preventing branch admins from acting across the whole clan).
   */
  async getAdminGenealogyIds(userId: string): Promise<string[]> {
    if (await this.isSystemAdmin(userId)) {
      const all = await this.prisma.genealogy.findMany({
        select: { id: true },
        where: { deletedAt: null },
      });
      return all.map((g) => g.id);
    }

    const now = new Date();
    const [created, memberOf, granted] = await Promise.all([
      this.prisma.genealogy.findMany({
        select: { id: true },
        where: { deletedAt: null, createdById: userId },
      }),
      this.prisma.genealogyMember.findMany({
        select: { genealogyId: true },
        where: {
          userId,
          genealogy: { deletedAt: null },
          role: GenealogyMemberRole.GENEALOGY_ADMIN,
        },
      }),
      this.prisma.genealogyAccess.findMany({
        select: { genealogyId: true },
        where: {
          userId,
          genealogy: { deletedAt: null },
          accessLevel: CrossGenealogyAccessLevel.ADMIN,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      }),
    ]);

    return [
      ...new Set([
        ...created.map((g) => g.id),
        ...memberOf.map((m) => m.genealogyId),
        ...granted.map((g) => g.genealogyId),
      ]),
    ];
  }

  async canAccessPerson(userId: string, personId: string): Promise<boolean> {
    const person = await this.prisma.person.findFirst({
      select: { id: true },
      where: { id: personId, deletedAt: null },
    });
    if (!person) return false;
    if (await this.isSystemAdmin(userId)) return true;

    const [userLink, directGrant, readableGenealogies] = await Promise.all([
      this.prisma.userPerson.findUnique({
        select: { id: true },
        where: { userId_personId: { userId, personId } },
      }),
      this.prisma.personAccess.findUnique({
        select: { id: true },
        where: { personId_userId: { userId, personId } },
      }),
      this.getReadableGenealogyIds(userId),
    ]);

    if (userLink || directGrant) return true;
    if (!readableGenealogies.length) return false;

    const memberships = await this.prisma.genealogyPerson.findMany({
      select: { branchId: true, genealogyId: true, privacyLevel: true },
      where: {
        personId,
        deletedAt: null,
        genealogyId: { in: readableGenealogies },
      },
    });

    for (const gp of memberships) {
      const level = await this.getGenealogyAccessLevel(userId, gp.genealogyId);
      if (this.isProfileVisibleForAccessLevel(gp.privacyLevel, level)) {
        return true;
      }
    }

    return false;
  }

  isProfileVisibleForAccessLevel(
    privacyLevel: MediaVisibility,
    accessLevel: EffectiveAccessLevel,
  ): boolean {
    if (accessLevel === 'NONE') return false;
    if (accessLevel === 'ADMIN') return true;
    if (privacyLevel === MediaVisibility.PRIVATE || privacyLevel === MediaVisibility.ADMIN_ONLY) {
      return false;
    }
    if (privacyLevel === MediaVisibility.BRANCH && accessLevel === 'VIEW') {
      return false;
    }
    return true;
  }

  /**
   * Protects living persons' sensitive fields when viewed by a Guest / public VIEW-only caller.
   */
  sanitizePersonForAccessLevel<
    T extends {
      livingStatus: string;
      notes?: null | string;
      customFields?: unknown;
      birthDay?: null | number;
      biography?: null | string;
      birthMonth?: null | number;
      birthPlace?: null | string;
      occupation?: null | string;
      birthDateText?: null | string;
      historicalNotes?: null | string;
    },
  >(person: T, accessLevel: EffectiveAccessLevel, hasDirectLink = false): T {
    if (
      hasDirectLink ||
      ACCESS_RANK[accessLevel] >= ACCESS_RANK.PROPOSE ||
      person.livingStatus !== LivingStatus.ALIVE
    ) {
      return person;
    }

    return {
      ...person,
      notes: null,
      birthDay: null,
      biography: null,
      birthMonth: null,
      birthPlace: null,
      occupation: null,
      customFields: null,
      birthDateText: null,
      historicalNotes: null,
    };
  }

  // ============================================================
  // MATERNAL GENEALOGY NAVIGATION & PER-MOTHER AUTHORIZATION
  // ============================================================

  /**
   * Pure graph algorithm computing which connector Person IDs inside `sourceGenealogyId`
   * belong to `selfPersonIds`'s TRUE maternal lineage (mother, paternal grandmother,
   * paternal great-grandmother, etc.) or own/descendant marriages.
   *
   * Multi-wife rule (Section 7.2):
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
        // Never treat STEP_MOTHER or STEP_FATHER as blood/adoptive maternal lineage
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
          // Resolve true mother from the specific marriageId on the father-child relationship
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
   * Computes a map of `connectorPersonId -> MaternalGenealogyTarget` for all connectors
   * in `sourceGenealogyId` that the caller is BOTH:
   * 1. Lineally eligible to navigate through (per-mother rule when caller has a SELF Person), AND
   * 2. Authorized to view on the target genealogy (`getGenealogyAccessLevel !== 'NONE'`).
   */
  async getAuthorizedMaternalTargetsMap(
    userId: string,
    sourceGenealogyId: string,
  ): Promise<Map<string, MaternalGenealogyTarget>> {
    const sourceAccess = await this.assertGenealogyAccess(userId, sourceGenealogyId, 'VIEW');
    const isSysAdmin = await this.isSystemAdmin(userId);
    const readableGenealogyIds = await this.getReadableGenealogyIds(userId);
    const otherReadableIds = readableGenealogyIds.filter((id) => id !== sourceGenealogyId);
    if (!otherReadableIds.length) {
      return new Map();
    }

    const [sourceProfiles, selfLinks] = await Promise.all([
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
    if (isSysAdmin) {
      eligibleConnectorIds = new Set(personsById.keys());
    } else if (selfIdsInSource.length > 0) {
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
    } else if (sourceAccess === 'ADMIN') {
      // Genealogy Admin without a personal SELF link in this genealogy can inspect linked clans they also have access to
      eligibleConnectorIds = new Set(personsById.keys());
    } else {
      // Regular Member/Guest without a verified SELF identity in sourceGenealogy cannot claim maternal lineage navigation
      return new Map();
    }

    if (eligibleConnectorIds.size === 0) {
      return new Map();
    }

    // Resolve CONFIRMED PersonIdentityLink equivalences (since Person rows are never auto-merged)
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

    // Look up natal/patrilineal profiles of eligible connectors in other readable genealogies
    const externalProfiles = await this.prisma.genealogyPerson.findMany({
      where: {
        deletedAt: null,
        isPatrilineal: true,
        genealogyId: { in: otherReadableIds },
        personId: { in: [...canonicalConnectorByLookupId.keys()] },
      },
      include: {
        person: { select: { id: true, fullName: true } },
        genealogy: {
          select: { id: true, name: true, slug: true, surname: true, visibility: true },
        },
      },
    });

    const result = new Map<string, MaternalGenealogyTarget>();
    const targetLevelCache = new Map<string, EffectiveAccessLevel>();
    for (const ext of externalProfiles) {
      const sourceConnectorId = canonicalConnectorByLookupId.get(ext.personId) ?? ext.personId;
      if (result.has(sourceConnectorId)) continue;
      let targetLevel = targetLevelCache.get(ext.genealogyId);
      if (!targetLevel) {
        targetLevel = await this.getGenealogyAccessLevel(userId, ext.genealogyId);
        targetLevelCache.set(ext.genealogyId, targetLevel);
      }
      if (!this.isProfileVisibleForAccessLevel(ext.privacyLevel, targetLevel)) continue;
      if (targetLevel === 'NONE') continue;
      result.set(sourceConnectorId, {
        accessLevel: targetLevel,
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

  /**
   * Authorizes opening the maternal/natal genealogy linked through `connectorPersonId`
   * from `sourceGenealogyId`. Throws ForbiddenException if:
   * - Caller cannot view `sourceGenealogyId`, OR
   * - `connectorPersonId` is a co-wife / outside caller's maternal lineage (Section 7.2), OR
   * - Caller lacks view permission on the target genealogy (Section 7.3).
   */
  async checkMaternalGenealogyNavigation(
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
}
