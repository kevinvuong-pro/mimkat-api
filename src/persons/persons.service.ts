import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';

import {
  CreatePersonDto,
  UpdatePersonDto,
  LinkUserPersonDto,
  ProposeIdentityLinkDto,
} from '@/persons/dto/person.dto';
import {
  Prisma,
  ApprovalStatus,
  MediaVisibility,
  ApprovalActionType,
  IdentityLinkStatus,
  VerificationStatus,
} from '@/generated/prisma/client';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { RbacService, SYSTEM_ADMIN_ROLE_NAME } from '@/rbac/rbac.service';
import { TreeService, type MaternalGenealogyTarget } from '@/tree/tree.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { isVisibilityAllowed, sanitizeLivingPerson } from '@/common/utils/genealogy-privacy.util';

@Injectable()
export class PersonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly rbacService: RbacService,
    private readonly treeService: TreeService,
  ) {}

  private canManagePersons(userId: string): Promise<boolean> {
    return this.rbacService.hasAnyPermission(userId, [
      { action: 'update', resource: 'persons' },
      { action: 'delete', resource: 'persons' },
      { action: 'update', resource: 'genealogies' },
    ]);
  }

  async create(userId: string, dto: CreatePersonDto) {
    return this.prisma.$transaction(async (tx) => {
      const person = await tx.person.create({
        data: {
          ...dto,
          verificationStatus: VerificationStatus.CONFIRMED,
        },
      });

      await this.auditService.record(
        {
          actorId: userId,
          action: 'CREATE',
          afterData: person,
          entityId: person.id,
          entityType: 'Person',
        },
        tx,
      );

      return person;
    });
  }

  async findAll(userId: string, pagination: PaginationParams, search?: string) {
    const canManage = await this.canManagePersons(userId);
    const andClauses: Prisma.PersonWhereInput[] = [];

    if (search?.trim()) {
      andClauses.push({
        OR: [
          { fullName: { mode: 'insensitive', contains: search.trim() } },
          { commonName: { mode: 'insensitive', contains: search.trim() } },
          { courtesyName: { mode: 'insensitive', contains: search.trim() } },
        ],
      });
    }

    if (!canManage) {
      andClauses.push({
        OR: [
          { userLinks: { some: { userId } } },
          { genealogyProfiles: { none: { deletedAt: null } } },
          {
            genealogyProfiles: {
              some: {
                deletedAt: null,
                privacyLevel: {
                  notIn: [MediaVisibility.PRIVATE, MediaVisibility.ADMIN_ONLY],
                },
              },
            },
          },
        ],
      });
    }

    const where: Prisma.PersonWhereInput = {
      deletedAt: null,
      ...(andClauses.length ? { AND: andClauses } : {}),
    };

    const [rawItems, total] = await Promise.all([
      this.prisma.person.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { fullName: 'asc' },
        include: canManage
          ? undefined
          : {
              userLinks: { where: { userId }, select: { id: true } },
            },
      }),
      this.prisma.person.count({ where }),
    ]);

    if (canManage) {
      return createPaginatedData(rawItems, total, pagination.page, pagination.limit);
    }

    const items = rawItems.map((item) => {
      const hasDirect = Boolean((item as { userLinks?: unknown[] }).userLinks?.length);
      const sanitized = sanitizeLivingPerson(item, false, hasDirect);
      const { userLinks: _ul, ...cleanItem } = sanitized as typeof sanitized & {
        userLinks?: unknown;
      };
      return cleanItem;
    });

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async findOne(userId: string, personId: string) {
    const [canManage, canUpdatePerson, canManageContent, directLink] = await Promise.all([
      this.canManagePersons(userId),
      this.rbacService.hasPermission(userId, 'persons', 'update'),
      this.rbacService.hasPermission(userId, 'content', 'manage'),
      this.prisma.userPerson.findUnique({
        select: { id: true },
        where: { userId_personId: { userId, personId } },
      }),
    ]);

    const person = await this.prisma.person.findFirst({
      where: { id: personId, deletedAt: null },
      include: {
        userLinks: { select: { id: true, userId: true, linkType: true, isPrimary: true } },
        genealogyProfiles: {
          where: { deletedAt: null, genealogy: { deletedAt: null } },
          include: {
            branch: { select: { id: true, code: true, name: true } },
            genealogy: { select: { id: true, name: true, slug: true, surname: true } },
          },
        },
        mediaItems: {
          where: { deletedAt: null, genealogy: { deletedAt: null } },
          select: {
            id: true,
            title: true,
            mimeType: true,
            isDocument: true,
            visibility: true,
            genealogyId: true,
            uploadedById: true,
          },
        },
      },
    });
    if (!person) throw new NotFoundException('Person not found');

    const visibleProfiles = person.genealogyProfiles.filter((gp) =>
      isVisibilityAllowed(gp.privacyLevel, canManage, Boolean(directLink)),
    );
    if (
      !canManage &&
      !directLink &&
      person.genealogyProfiles.length > 0 &&
      !visibleProfiles.length
    ) {
      throw new ForbiddenException('Insufficient permissions for this private person profile');
    }

    const maternalTargets: MaternalGenealogyTarget[] = [];
    const seenTargetGenealogyIds = new Set<string>();
    for (const gp of visibleProfiles) {
      const targetsMap = await this.treeService.getAuthorizedMaternalTargetsMap(
        userId,
        gp.genealogyId,
      );
      const target = targetsMap.get(personId);
      if (target && !seenTargetGenealogyIds.has(target.genealogyId)) {
        seenTargetGenealogyIds.add(target.genealogyId);
        maternalTargets.push(target);
      }
    }

    const [rawParents, rawChildren, rawMarriages] = await Promise.all([
      this.prisma.parentChildRelationship.findMany({
        where: { deletedAt: null, childId: personId, genealogy: { deletedAt: null } },
        include: {
          parent: { select: { id: true, gender: true, fullName: true, birthYear: true } },
        },
      }),
      this.prisma.parentChildRelationship.findMany({
        where: { deletedAt: null, parentId: personId, genealogy: { deletedAt: null } },
        include: {
          child: { select: { id: true, gender: true, fullName: true, birthYear: true } },
        },
      }),
      this.prisma.marriage.findMany({
        where: {
          deletedAt: null,
          genealogy: { deletedAt: null },
          OR: [{ personAId: personId }, { personBId: personId }],
        },
        include: {
          personA: { select: { id: true, gender: true, fullName: true } },
          personB: { select: { id: true, gender: true, fullName: true } },
        },
      }),
    ]);

    const relatedPersonIds = [
      ...new Set([
        ...rawParents.map((p) => p.parentId),
        ...rawChildren.map((c) => c.childId),
        ...rawMarriages.flatMap((m) => [m.personAId, m.personBId]),
      ]),
    ];

    const visibleRelatedIds = new Set<string>([personId]);
    if (canManage) {
      for (const id of relatedPersonIds) visibleRelatedIds.add(id);
    } else if (relatedPersonIds.length > 0) {
      const relProfiles = await this.prisma.genealogyPerson.findMany({
        select: { personId: true, privacyLevel: true },
        where: {
          deletedAt: null,
          genealogy: { deletedAt: null },
          personId: { in: relatedPersonIds },
        },
      });
      const profilesByPerson = new Map<string, MediaVisibility[]>();
      for (const rp of relProfiles) {
        const list = profilesByPerson.get(rp.personId) ?? [];
        list.push(rp.privacyLevel);
        profilesByPerson.set(rp.personId, list);
      }
      for (const id of relatedPersonIds) {
        const levels = profilesByPerson.get(id);
        if (!levels || levels.some((lvl) => isVisibilityAllowed(lvl, false))) {
          visibleRelatedIds.add(id);
        }
      }
    }

    const parents = rawParents.filter((p) => visibleRelatedIds.has(p.parentId));
    const children = rawChildren.filter((c) => visibleRelatedIds.has(c.childId));
    const marriages = rawMarriages.filter(
      (m) => visibleRelatedIds.has(m.personAId) && visibleRelatedIds.has(m.personBId),
    );

    const visibleMediaItems = person.mediaItems.filter((m) =>
      isVisibilityAllowed(m.visibility, canManage || canManageContent, m.uploadedById === userId),
    );

    const sanitized = sanitizeLivingPerson(person, canManage, Boolean(directLink));

    return {
      ...sanitized,
      maternalTargets,
      canEdit: canUpdatePerson,
      genealogyProfiles: visibleProfiles,
      relationships: { parents, children, marriages },
      mediaItems: visibleMediaItems.map(({ genealogyId: _g, uploadedById: _u, ...rest }) => rest),
      userLinks: canUpdatePerson
        ? person.userLinks
        : person.userLinks.filter((l) => l.userId === userId),
    };
  }

  async update(userId: string, personId: string, dto: UpdatePersonDto) {
    const existing = await this.prisma.person.findFirst({
      where: { id: personId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Person not found');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.person.update({
        data: dto,
        where: { id: personId },
      });

      await this.auditService.record(
        {
          actorId: userId,
          action: 'UPDATE',
          afterData: updated,
          entityId: personId,
          beforeData: existing,
          entityType: 'Person',
        },
        tx,
      );

      return updated;
    });
  }

  async softDelete(userId: string, personId: string, reason?: string) {
    const existing = await this.prisma.person.findFirst({
      where: { id: personId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Person not found');

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const deleted = await tx.person.update({
        where: { id: personId },
        data: { deletedAt: now },
      });
      await tx.genealogyPerson.updateMany({
        data: { deletedAt: now },
        where: { personId, deletedAt: null },
      });
      await this.auditService.record(
        {
          actorId: userId,
          action: 'DELETE',
          afterData: deleted,
          entityId: personId,
          beforeData: existing,
          entityType: 'Person',
          reason: reason ?? null,
        },
        tx,
      );
      return { id: personId, deleted: true };
    });
  }

  async linkUser(actorId: string, personId: string, dto: LinkUserPersonDto) {
    const [person, targetUser] = await Promise.all([
      this.prisma.person.findFirst({
        select: { id: true },
        where: { id: personId, deletedAt: null },
      }),
      this.prisma.user.findUnique({
        where: { id: dto.userId },
        select: {
          id: true,
          roles: { select: { role: { select: { name: true } } } },
        },
      }),
    ]);
    if (!person) throw new NotFoundException('Person not found');
    if (!targetUser) throw new NotFoundException('Target user not found');

    const isTargetSystemAdmin = targetUser.roles?.some(
      ({ role }) => role.name === SYSTEM_ADMIN_ROLE_NAME,
    );
    if (isTargetSystemAdmin) {
      throw new BadRequestException(
        'Tài khoản quản trị viên hệ thống không được phép liên kết với hồ sơ cá nhân trong gia phả',
      );
    }

    const link = await this.prisma.userPerson.upsert({
      where: { userId_personId: { personId, userId: dto.userId } },
      update: {
        assignedById: actorId,
        linkType: dto.linkType,
        notes: dto.notes ?? null,
        isPrimary: dto.isPrimary ?? false,
      },
      create: {
        personId,
        userId: dto.userId,
        assignedById: actorId,
        linkType: dto.linkType,
        notes: dto.notes ?? null,
        isPrimary: dto.isPrimary ?? false,
      },
    });

    await this.auditService.record({
      actorId,
      action: 'LINK',
      afterData: link,
      entityId: link.id,
      entityType: 'UserPerson',
    });

    return link;
  }

  /**
   * Proposes linking two Person records as the same individual.
   * Never auto-merges; creates an ApprovalRequest and records an AuditLog entry.
   */
  async proposeIdentityLink(userId: string, dto: ProposeIdentityLinkDto) {
    if (dto.sourcePersonId === dto.targetPersonId) {
      throw new BadRequestException('Cannot link a person to themselves');
    }

    const foundPersons = await this.prisma.person.count({
      where: { deletedAt: null, id: { in: [dto.sourcePersonId, dto.targetPersonId] } },
    });
    if (foundPersons < 2) {
      throw new NotFoundException('One or both person records not found');
    }

    const [first, second] = [dto.sourcePersonId, dto.targetPersonId].sort();
    return this.prisma.$transaction(async (tx) => {
      const link = await tx.personIdentityLink.upsert({
        where: { sourcePersonId_targetPersonId: { sourcePersonId: first, targetPersonId: second } },
        update: {
          proposedById: userId,
          reason: dto.reason ?? null,
          status: IdentityLinkStatus.PENDING,
          evidenceText: dto.evidenceText ?? null,
        },
        create: {
          proposedById: userId,
          sourcePersonId: first,
          targetPersonId: second,
          reason: dto.reason ?? null,
          status: IdentityLinkStatus.PENDING,
          evidenceText: dto.evidenceText ?? null,
        },
      });

      await tx.approvalRequest.create({
        data: {
          entityId: link.id,
          requesterId: userId,
          reason: dto.reason ?? null,
          status: ApprovalStatus.PENDING,
          entityType: 'PersonIdentityLink',
          genealogyId: dto.genealogyId ?? null,
          actionType: ApprovalActionType.LINK_IDENTITY,
          proposedData: {
            linkId: link.id,
            sourcePersonId: first,
            targetPersonId: second,
            evidenceText: dto.evidenceText ?? null,
          },
        },
      });

      await this.auditService.record(
        {
          actorId: userId,
          afterData: link,
          entityId: link.id,
          action: 'PROPOSE_LINK',
          reason: dto.reason ?? null,
          entityType: 'PersonIdentityLink',
          genealogyId: dto.genealogyId ?? null,
        },
        tx,
      );

      return link;
    });
  }

  async listIdentityLinks(userId: string) {
    const canManage = await this.canManagePersons(userId);

    return this.prisma.personIdentityLink.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        approvedBy: { select: { id: true, fullName: true, email: canManage } },
        proposedBy: { select: { id: true, fullName: true, email: canManage } },
        sourcePerson: { select: { id: true, fullName: true, birthYear: true } },
        targetPerson: { select: { id: true, fullName: true, birthYear: true } },
      },
    });
  }
}
