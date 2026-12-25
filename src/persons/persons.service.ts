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
import {
  type EffectiveAccessLevel,
  ScopedAuthorizationService,
  type MaternalGenealogyTarget,
} from '@/scoped-authz/scoped-authorization.service';
import { PrismaService } from '@/prisma/prisma.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

@Injectable()
export class PersonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly scopedAuthz: ScopedAuthorizationService,
  ) {}

  private async canEditPerson(userId: string, personId: string): Promise<boolean> {
    if (await this.scopedAuthz.isSystemAdmin(userId)) return true;

    const access = await this.prisma.personAccess.findUnique({
      where: { personId_userId: { userId, personId } },
    });
    if (access && (access.accessLevel === 'ADMIN' || access.accessLevel === 'EDITOR')) {
      return true;
    }

    const profiles = await this.prisma.genealogyPerson.findMany({
      where: { personId, deletedAt: null },
      select: { branchId: true, genealogyId: true },
    });

    for (const gp of profiles) {
      const gLevel = await this.scopedAuthz.getGenealogyAccessLevel(userId, gp.genealogyId);
      if (gLevel === 'ADMIN' || gLevel === 'EDITOR') return true;
      if (gp.branchId) {
        const bLevel = await this.scopedAuthz.getBranchAccessLevel(userId, gp.branchId);
        if (bLevel === 'ADMIN' || bLevel === 'EDITOR') return true;
      }
    }

    return false;
  }

  async create(userId: string, dto: CreatePersonDto) {
    return this.prisma.$transaction(async (tx) => {
      const person = await tx.person.create({
        data: {
          ...dto,
          verificationStatus: VerificationStatus.CONFIRMED,
        },
      });

      await tx.personAccess.create({
        data: {
          userId,
          grantedById: userId,
          personId: person.id,
          accessLevel: 'ADMIN',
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
    const isSysAdmin = await this.scopedAuthz.isSystemAdmin(userId);
    const readableGenealogies = isSysAdmin
      ? []
      : await this.scopedAuthz.getReadableGenealogyIds(userId);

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
    if (!isSysAdmin) {
      const accessLevels = await Promise.all(
        readableGenealogies.map(async (gid) => ({
          gid,
          level: await this.scopedAuthz.getGenealogyAccessLevel(userId, gid),
        })),
      );
      const viewOnlyIds = accessLevels.filter((a) => a.level === 'VIEW').map((a) => a.gid);
      const memberOrHigherIds = accessLevels
        .filter((a) => a.level !== 'VIEW' && a.level !== 'NONE')
        .map((a) => a.gid);

      const profileVisibilityClauses: Prisma.PersonWhereInput[] = [];
      if (memberOrHigherIds.length) {
        profileVisibilityClauses.push({
          genealogyProfiles: {
            some: {
              deletedAt: null,
              genealogyId: { in: memberOrHigherIds },
              privacyLevel: {
                notIn: [MediaVisibility.PRIVATE, MediaVisibility.ADMIN_ONLY],
              },
            },
          },
        });
      }
      if (viewOnlyIds.length) {
        profileVisibilityClauses.push({
          genealogyProfiles: {
            some: {
              deletedAt: null,
              genealogyId: { in: viewOnlyIds },
              privacyLevel: {
                in: [MediaVisibility.PUBLIC, MediaVisibility.GENEALOGY],
              },
            },
          },
        });
      }

      andClauses.push({
        OR: [
          { userLinks: { some: { userId } } },
          { personAccesses: { some: { userId } } },
          ...profileVisibilityClauses,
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
        include: isSysAdmin
          ? undefined
          : {
              userLinks: { where: { userId }, select: { id: true } },
              personAccesses: { where: { userId }, select: { id: true } },
              genealogyProfiles: {
                select: { genealogyId: true },
                where: { deletedAt: null, genealogyId: { in: readableGenealogies } },
              },
            },
      }),
      this.prisma.person.count({ where }),
    ]);

    if (isSysAdmin) {
      return createPaginatedData(rawItems, total, pagination.page, pagination.limit);
    }

    const accessCache = new Map<string, EffectiveAccessLevel>();
    const items = await Promise.all(
      rawItems.map(async (item) => {
        const hasDirect =
          Boolean((item as { userLinks?: unknown[] }).userLinks?.length) ||
          Boolean((item as { personAccesses?: unknown[] }).personAccesses?.length);

        let bestLevel: EffectiveAccessLevel = 'VIEW';
        if (!hasDirect) {
          const profiles =
            (item as { genealogyProfiles?: Array<{ genealogyId: string }> }).genealogyProfiles ??
            [];
          for (const gp of profiles) {
            let lvl = accessCache.get(gp.genealogyId);
            if (!lvl) {
              lvl = await this.scopedAuthz.getGenealogyAccessLevel(userId, gp.genealogyId);
              accessCache.set(gp.genealogyId, lvl);
            }
            if (lvl === 'ADMIN') {
              bestLevel = 'ADMIN';
              break;
            }
            if (lvl === 'EDITOR') bestLevel = 'EDITOR';
            else if (lvl === 'PROPOSE' && bestLevel === 'VIEW') bestLevel = 'PROPOSE';
          }
        }

        const sanitized = this.scopedAuthz.sanitizePersonForAccessLevel(item, bestLevel, hasDirect);
        const {
          userLinks: _ul,
          personAccesses: _pa,
          genealogyProfiles: _gp,
          ...cleanItem
        } = sanitized as typeof sanitized & {
          userLinks?: unknown;
          personAccesses?: unknown;
          genealogyProfiles?: unknown;
        };
        return cleanItem;
      }),
    );

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async findOne(userId: string, personId: string) {
    const allowed = await this.scopedAuthz.canAccessPerson(userId, personId);
    if (!allowed) throw new ForbiddenException('Insufficient permissions for this person');

    const [isSysAdmin, readableGenealogies, directLink, directAccess, canEdit] = await Promise.all([
      this.scopedAuthz.isSystemAdmin(userId),
      this.scopedAuthz.getReadableGenealogyIds(userId),
      this.prisma.userPerson.findUnique({
        select: { id: true },
        where: { userId_personId: { userId, personId } },
      }),
      this.prisma.personAccess.findUnique({
        select: { accessLevel: true },
        where: { personId_userId: { userId, personId } },
      }),
      this.canEditPerson(userId, personId),
    ]);

    const person = await this.prisma.person.findFirst({
      where: { id: personId, deletedAt: null },
      include: {
        userLinks:
          isSysAdmin || canEdit
            ? { select: { id: true, userId: true, linkType: true, isPrimary: true } }
            : false,
        genealogyProfiles: {
          where: { deletedAt: null, genealogyId: { in: readableGenealogies } },
          include: {
            branch: { select: { id: true, code: true, name: true } },
            genealogy: { select: { id: true, name: true, slug: true, surname: true } },
          },
        },
        mediaItems: {
          where: { deletedAt: null, genealogyId: { in: readableGenealogies } },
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

    // Compute highest effective access across person's genealogies + check authorized maternal navigation targets
    let bestLevel: EffectiveAccessLevel = isSysAdmin ? 'ADMIN' : 'VIEW';
    const visibleProfiles: typeof person.genealogyProfiles = [];
    const maternalTargets: MaternalGenealogyTarget[] = [];
    const seenTargetGenealogyIds = new Set<string>();

    for (const gp of person.genealogyProfiles) {
      const level = await this.scopedAuthz.getGenealogyAccessLevel(userId, gp.genealogyId);
      if (this.scopedAuthz.isProfileVisibleForAccessLevel(gp.privacyLevel, level)) {
        visibleProfiles.push(gp);
        if (level === 'ADMIN') bestLevel = 'ADMIN';
        else if (level === 'EDITOR' && bestLevel !== 'ADMIN') bestLevel = 'EDITOR';
        else if (level === 'PROPOSE' && bestLevel === 'VIEW') bestLevel = 'PROPOSE';
      }

      const targetsMap = await this.scopedAuthz.getAuthorizedMaternalTargetsMap(
        userId,
        gp.genealogyId,
      );
      const target = targetsMap.get(personId);
      if (target && !seenTargetGenealogyIds.has(target.genealogyId)) {
        seenTargetGenealogyIds.add(target.genealogyId);
        maternalTargets.push(target);
      }
    }

    const [rawParents, rawChildren, rawMarriages] = readableGenealogies.length
      ? await Promise.all([
          this.prisma.parentChildRelationship.findMany({
            where: { deletedAt: null, childId: personId, genealogyId: { in: readableGenealogies } },
            include: {
              parent: { select: { id: true, gender: true, fullName: true, birthYear: true } },
            },
          }),
          this.prisma.parentChildRelationship.findMany({
            include: {
              child: { select: { id: true, gender: true, fullName: true, birthYear: true } },
            },
            where: {
              deletedAt: null,
              parentId: personId,
              genealogyId: { in: readableGenealogies },
            },
          }),
          this.prisma.marriage.findMany({
            where: {
              deletedAt: null,
              genealogyId: { in: readableGenealogies },
              OR: [{ personAId: personId }, { personBId: personId }],
            },
            include: {
              personA: { select: { id: true, gender: true, fullName: true } },
              personB: { select: { id: true, gender: true, fullName: true } },
            },
          }),
        ])
      : [[], [], []];

    const relatedPersonIds = [
      ...new Set([
        ...rawParents.map((p) => p.parentId),
        ...rawChildren.map((c) => c.childId),
        ...rawMarriages.flatMap((m) => [m.personAId, m.personBId]),
      ]),
    ];
    const visibleRelatedIds = new Set<string>([personId]);
    if (!isSysAdmin && relatedPersonIds.length > 0 && readableGenealogies.length > 0) {
      const relProfiles = await this.prisma.genealogyPerson.findMany({
        select: { personId: true, genealogyId: true, privacyLevel: true },
        where: {
          deletedAt: null,
          personId: { in: relatedPersonIds },
          genealogyId: { in: readableGenealogies },
        },
      });
      const levelCache = new Map<string, EffectiveAccessLevel>();
      for (const rp of relProfiles) {
        let lvl = levelCache.get(rp.genealogyId);
        if (!lvl) {
          lvl = await this.scopedAuthz.getGenealogyAccessLevel(userId, rp.genealogyId);
          levelCache.set(rp.genealogyId, lvl);
        }
        if (this.scopedAuthz.isProfileVisibleForAccessLevel(rp.privacyLevel, lvl)) {
          visibleRelatedIds.add(rp.personId);
        }
      }
    } else if (isSysAdmin) {
      for (const id of relatedPersonIds) visibleRelatedIds.add(id);
    }

    const parents = rawParents.filter((p) => visibleRelatedIds.has(p.parentId));
    const children = rawChildren.filter((c) => visibleRelatedIds.has(c.childId));
    const marriages = rawMarriages.filter(
      (m) => visibleRelatedIds.has(m.personAId) && visibleRelatedIds.has(m.personBId),
    );

    const visibleMediaItems = [];
    for (const m of person.mediaItems) {
      if (isSysAdmin || m.uploadedById === userId) {
        visibleMediaItems.push(m);
        continue;
      }
      const mLevel = await this.scopedAuthz.getGenealogyAccessLevel(userId, m.genealogyId);
      if (this.scopedAuthz.isProfileVisibleForAccessLevel(m.visibility, mLevel)) {
        visibleMediaItems.push(m);
      }
    }

    const sanitized = this.scopedAuthz.sanitizePersonForAccessLevel(
      person,
      bestLevel,
      Boolean(directLink || directAccess),
    );

    return {
      ...sanitized,
      canEdit,
      maternalTargets,
      genealogyProfiles: visibleProfiles,
      relationships: { parents, children, marriages },
      mediaItems: visibleMediaItems.map(({ genealogyId: _g, uploadedById: _u, ...rest }) => rest),
    };
  }

  async update(userId: string, personId: string, dto: UpdatePersonDto) {
    const existing = await this.prisma.person.findFirst({
      where: { id: personId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Person not found');

    const editable = await this.canEditPerson(userId, personId);
    if (!editable) {
      throw new ForbiddenException('Insufficient permissions to update this person');
    }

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

    const isSysAdmin = await this.scopedAuthz.isSystemAdmin(userId);
    if (!isSysAdmin) {
      const adminGenealogies = await this.scopedAuthz.getAdminGenealogyIds(userId);
      const inAdminGenealogy = adminGenealogies.length
        ? await this.prisma.genealogyPerson.findFirst({
            select: { genealogyId: true },
            where: { personId, deletedAt: null, genealogyId: { in: adminGenealogies } },
          })
        : null;
      const directAdmin = await this.prisma.personAccess.findUnique({
        where: { personId_userId: { userId, personId } },
      });
      if (!inAdminGenealogy && directAdmin?.accessLevel !== 'ADMIN') {
        throw new ForbiddenException('Only System Admin or Genealogy Admin can delete a Person');
      }
    }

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
      this.prisma.user.findUnique({ select: { id: true }, where: { id: dto.userId } }),
    ]);
    if (!person) throw new NotFoundException('Person not found');
    if (!targetUser) throw new NotFoundException('Target user not found');

    const isSysAdmin = await this.scopedAuthz.isSystemAdmin(actorId);
    if (!isSysAdmin) {
      const [adminGenealogies, directAccess] = await Promise.all([
        this.scopedAuthz.getAdminGenealogyIds(actorId),
        this.prisma.personAccess.findUnique({
          select: { accessLevel: true },
          where: { personId_userId: { personId, userId: actorId } },
        }),
      ]);
      const inAdminGenealogy = adminGenealogies.length
        ? await this.prisma.genealogyPerson.findFirst({
            select: { id: true },
            where: { personId, deletedAt: null, genealogyId: { in: adminGenealogies } },
          })
        : null;
      if (!inAdminGenealogy && directAccess?.accessLevel !== 'ADMIN') {
        throw new ForbiddenException(
          'Only System Admin or Genealogy Admin can link a user account to a person',
        );
      }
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

    const [canSource, canTarget] = await Promise.all([
      this.scopedAuthz.canAccessPerson(userId, dto.sourcePersonId),
      this.scopedAuthz.canAccessPerson(userId, dto.targetPersonId),
    ]);
    if (!canSource || !canTarget) {
      throw new ForbiddenException('Insufficient permissions to access both person records');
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
    const isSysAdmin = await this.scopedAuthz.isSystemAdmin(userId);
    const readableGenealogies = isSysAdmin
      ? []
      : await this.scopedAuthz.getReadableGenealogyIds(userId);

    return this.prisma.personIdentityLink.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        approvedBy: { select: { id: true, fullName: true, email: isSysAdmin } },
        proposedBy: { select: { id: true, fullName: true, email: isSysAdmin } },
        sourcePerson: { select: { id: true, fullName: true, birthYear: true } },
        targetPerson: { select: { id: true, fullName: true, birthYear: true } },
      },
      where: isSysAdmin
        ? {}
        : {
            OR: [
              { proposedById: userId },
              ...(readableGenealogies.length
                ? [
                    {
                      AND: [
                        {
                          sourcePerson: {
                            genealogyProfiles: {
                              some: { deletedAt: null, genealogyId: { in: readableGenealogies } },
                            },
                          },
                        },
                        {
                          targetPerson: {
                            genealogyProfiles: {
                              some: { deletedAt: null, genealogyId: { in: readableGenealogies } },
                            },
                          },
                        },
                      ],
                    },
                  ]
                : []),
            ],
          },
    });
  }
}
