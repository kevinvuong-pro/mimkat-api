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
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';
import { Prisma, IdentityLinkStatus, VerificationStatus } from '@/generated/prisma/client';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

@Injectable()
export class PersonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly scopedAuthz: ScopedAuthorizationService,
  ) {}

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
          entityId: person.id,
          entityType: 'Person',
          afterData: person as unknown as Prisma.InputJsonValue,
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

    const where: Prisma.PersonWhereInput = {
      deletedAt: null,
      ...(search?.trim()
        ? {
            OR: [
              { fullName: { mode: 'insensitive', contains: search.trim() } },
              { commonName: { mode: 'insensitive', contains: search.trim() } },
              { courtesyName: { mode: 'insensitive', contains: search.trim() } },
            ],
          }
        : {}),
      ...(isSysAdmin
        ? {}
        : {
            OR: [
              { userLinks: { some: { userId } } },
              { personAccesses: { some: { userId } } },
              ...(readableGenealogies.length
                ? [
                    {
                      genealogyProfiles: {
                        some: {
                          deletedAt: null,
                          genealogyId: { in: readableGenealogies },
                        },
                      },
                    },
                  ]
                : []),
            ],
          }),
    };

    const [items, total] = await Promise.all([
      this.prisma.person.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.person.count({ where }),
    ]);

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async findOne(userId: string, personId: string) {
    const allowed = await this.scopedAuthz.canAccessPerson(userId, personId);
    if (!allowed) throw new ForbiddenException('Insufficient permissions for this person');

    const readableGenealogies = await this.scopedAuthz.getReadableGenealogyIds(userId);
    const person = await this.prisma.person.findFirst({
      where: { id: personId, deletedAt: null },
      include: {
        userLinks: {
          select: { id: true, userId: true, linkType: true, isPrimary: true },
        },
        genealogyProfiles: {
          where: { deletedAt: null, genealogyId: { in: readableGenealogies } },
          include: {
            branch: { select: { id: true, code: true, name: true } },
            genealogy: { select: { id: true, name: true, slug: true } },
          },
        },
      },
    });
    if (!person) throw new NotFoundException('Person not found');
    return person;
  }

  async update(userId: string, personId: string, dto: UpdatePersonDto) {
    const existing = await this.prisma.person.findFirst({
      where: { id: personId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Person not found');

    const isSysAdmin = await this.scopedAuthz.isSystemAdmin(userId);
    if (!isSysAdmin) {
      const access = await this.prisma.personAccess.findUnique({
        where: { personId_userId: { userId, personId } },
      });
      if (!access || (access.accessLevel !== 'ADMIN' && access.accessLevel !== 'EDITOR')) {
        const readableAdmin = await this.scopedAuthz.getAdminGenealogyIds(userId);
        const inAdminGenealogy = readableAdmin.length
          ? await this.prisma.genealogyPerson.findFirst({
              select: { id: true },
              where: { personId, deletedAt: null, genealogyId: { in: readableAdmin } },
            })
          : null;
        if (!inAdminGenealogy) {
          throw new ForbiddenException('Insufficient permissions to update this person');
        }
      }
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
          entityId: personId,
          entityType: 'Person',
          afterData: updated as unknown as Prisma.InputJsonValue,
          beforeData: existing as unknown as Prisma.InputJsonValue,
        },
        tx,
      );

      return updated;
    });
  }

  async linkUser(actorId: string, personId: string, dto: LinkUserPersonDto) {
    const isSysAdmin = await this.scopedAuthz.isSystemAdmin(actorId);
    if (!isSysAdmin) {
      const access = await this.prisma.personAccess.findUnique({
        where: { personId_userId: { personId, userId: actorId } },
      });
      if (!access || (access.accessLevel !== 'ADMIN' && access.accessLevel !== 'EDITOR')) {
        const adminGenealogies = await this.scopedAuthz.getAdminGenealogyIds(actorId);
        const inAdminGenealogy = adminGenealogies.length
          ? await this.prisma.genealogyPerson.findFirst({
              select: { id: true },
              where: { personId, deletedAt: null, genealogyId: { in: adminGenealogies } },
            })
          : null;
        if (!inAdminGenealogy) {
          throw new ForbiddenException('Insufficient permissions to link a user to this person');
        }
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
      entityId: link.id,
      entityType: 'UserPerson',
      afterData: link as unknown as Prisma.InputJsonValue,
    });

    return link;
  }

  /**
   * Proposes linking two Person records as the same individual.
   * Never auto-merges; must be reviewed & approved separately.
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
    return this.prisma.personIdentityLink.upsert({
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
  }
}
