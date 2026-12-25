import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '@/prisma/prisma.service';
import { KinshipResolver } from '@/kinship/kinship-engine';
import { REGIONAL_RULESETS } from '@/kinship/regional-rules';
import { KinshipRuleSetScope } from '@/generated/prisma/client';
import { buildKinshipGraph } from '@/kinship/relationship-path-finder';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';
import type { KinshipRuleOverride, KinshipResolutionResult } from '@/kinship/kinship.types';

export interface ResolveKinshipQueryDto {
  personAId: string;
  personBId: string;
  genealogyId?: string;
  includeCrossGenealogy?: boolean;
  regionCode?: 'vi-north' | 'vi-south' | 'vi-central';
}

export interface UpsertGenealogyKinshipRuleInput {
  ruleKey: string;
  callSelf: string;
  callTarget: string;
  lineageSide?: string;
  relationLabel: string;
  reverseCallSelf: string;
  generationDelta?: number;
  reverseCallTarget: string;
  reverseRelationLabel: string;
}

@Injectable()
export class KinshipService {
  private readonly resolver = new KinshipResolver();

  constructor(
    private readonly prisma: PrismaService,
    private readonly scopedAuthz: ScopedAuthorizationService,
  ) {}

  async listRuleSets() {
    const dbRuleSets = await this.prisma.kinshipRuleSet.findMany({
      where: { isActive: true },
      include: { _count: { select: { rules: true } } },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
    return {
      ruleSets: dbRuleSets,
      builtInRegionalProfiles: Object.values(REGIONAL_RULESETS).map((r) => ({
        code: r.code,
        name: r.name,
        region: r.region,
      })),
    };
  }

  async listGenealogyRules(userId: string, genealogyId: string) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'VIEW');
    return this.prisma.kinshipRule.findMany({
      orderBy: [{ priority: 'desc' }, { ruleKey: 'asc' }],
      where: {
        isActive: true,
        ruleSet: { genealogyId, isActive: true },
      },
    });
  }

  async upsertGenealogyRule(
    userId: string,
    genealogyId: string,
    dto: UpsertGenealogyKinshipRuleInput,
  ) {
    await this.scopedAuthz.assertGenealogyAccess(userId, genealogyId, 'ADMIN');
    const genealogy = await this.prisma.genealogy.findFirst({
      where: { deletedAt: null, id: genealogyId },
      select: { id: true, name: true, slug: true, defaultRuleSetId: true },
    });
    if (!genealogy) throw new NotFoundException('Genealogy not found');

    const code = `${genealogy.slug}-custom`;
    const ruleSet =
      (await this.prisma.kinshipRuleSet.findFirst({
        where: { genealogyId, scope: KinshipRuleSetScope.GENEALOGY_OVERRIDE },
      })) ??
      (await this.prisma.kinshipRuleSet.upsert({
        where: { code },
        update: { isActive: true },
        create: {
          code,
          genealogyId,
          scope: KinshipRuleSetScope.GENEALOGY_OVERRIDE,
          name: `Quy ước xưng hô riêng — ${genealogy.name}`,
          parentRuleSetId: genealogy.defaultRuleSetId ?? null,
        },
      }));

    return this.prisma.kinshipRule.upsert({
      where: { ruleSetId_ruleKey: { ruleKey: dto.ruleKey, ruleSetId: ruleSet.id } },
      update: {
        isActive: true,
        callSelf: dto.callSelf,
        callTarget: dto.callTarget,
        relationLabel: dto.relationLabel,
        reverseCallSelf: dto.reverseCallSelf,
        reverseCallTarget: dto.reverseCallTarget,
        reverseRelationLabel: dto.reverseRelationLabel,
      },
      create: {
        ruleKey: dto.ruleKey,
        ruleSetId: ruleSet.id,
        callSelf: dto.callSelf,
        callTarget: dto.callTarget,
        relationLabel: dto.relationLabel,
        reverseCallSelf: dto.reverseCallSelf,
        reverseCallTarget: dto.reverseCallTarget,
        generationDelta: dto.generationDelta ?? 0,
        lineageSide: dto.lineageSide ?? 'EXTENDED',
        reverseRelationLabel: dto.reverseRelationLabel,
      },
    });
  }

  async resolve(userId: string, dto: ResolveKinshipQueryDto): Promise<KinshipResolutionResult> {
    const readableIds = await this.scopedAuthz.getReadableGenealogyIds(userId);
    const scopeIds = dto.includeCrossGenealogy
      ? readableIds
      : dto.genealogyId
        ? readableIds.includes(dto.genealogyId)
          ? [dto.genealogyId]
          : []
        : readableIds;

    if (!scopeIds.length) {
      return this.resolver.resolve(buildKinshipGraph([], [], []), dto.personAId, dto.personBId, {
        regionCode: dto.regionCode,
      });
    }

    const [profiles, pcEdges, marriages, siblings, ruleOverrides, genealogyMeta] =
      await Promise.all([
        this.prisma.genealogyPerson.findMany({
          include: { person: true },
          where: { deletedAt: null, genealogyId: { in: scopeIds } },
        }),
        this.prisma.parentChildRelationship.findMany({
          where: { deletedAt: null, genealogyId: { in: scopeIds } },
        }),
        this.prisma.marriage.findMany({
          where: { deletedAt: null, genealogyId: { in: scopeIds } },
        }),
        this.prisma.siblingRelationship.findMany({
          where: { deletedAt: null, genealogyId: { in: scopeIds } },
        }),
        dto.genealogyId && readableIds.includes(dto.genealogyId)
          ? this.prisma.kinshipRule.findMany({
              where: {
                isActive: true,
                ruleSet: { isActive: true, genealogyId: dto.genealogyId },
              },
            })
          : Promise.resolve([]),
        dto.genealogyId && !dto.regionCode && readableIds.includes(dto.genealogyId)
          ? this.prisma.genealogy.findUnique({
              where: { id: dto.genealogyId },
              select: { defaultRuleSet: { select: { code: true } } },
            })
          : Promise.resolve(null),
      ]);

    const nodeMap = new Map<
      string,
      {
        id: string;
        fullName: string;
        genealogyIds: string[];
        birthDay: null | number;
        birthYear: null | number;
        birthMonth: null | number;
        generationIndex: null | number;
        birthOrderInFamily: null | number;
        gender: 'MALE' | 'OTHER' | 'FEMALE' | 'UNKNOWN';
      }
    >();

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

    const visibleProfiles = profiles.filter((gp) => {
      const level = accessLevelByGenealogy.get(gp.genealogyId) ?? 'NONE';
      return this.scopedAuthz.isProfileVisibleForAccessLevel(gp.privacyLevel, level);
    });

    const allProfilePersonIds = [...new Set(visibleProfiles.map((gp) => gp.personId))];
    const confirmedIdentityLinks = allProfilePersonIds.length
      ? ((await this.prisma.personIdentityLink?.findMany({
          select: { sourcePersonId: true, targetPersonId: true },
          where: {
            status: 'CONFIRMED',
            sourcePersonId: { in: allProfilePersonIds },
            targetPersonId: { in: allProfilePersonIds },
          },
        })) ?? [])
      : [];

    const parentUF = new Map<string, string>();
    const findCanonical = (id: string): string => {
      const p = parentUF.get(id);
      if (!p || p === id) return id;
      const root = findCanonical(p);
      parentUF.set(id, root);
      return root;
    };
    for (const link of confirmedIdentityLinks) {
      const rA = findCanonical(link.sourcePersonId);
      const rB = findCanonical(link.targetPersonId);
      if (rA !== rB) parentUF.set(rB, rA);
    }

    for (const gp of visibleProfiles) {
      const canonicalId = findCanonical(gp.personId);
      const existing = nodeMap.get(canonicalId);
      if (existing) {
        if (!existing.genealogyIds.includes(gp.genealogyId)) {
          existing.genealogyIds.push(gp.genealogyId);
        }
        if (existing.birthOrderInFamily === null && gp.birthOrderInFamily !== null) {
          existing.birthOrderInFamily = gp.birthOrderInFamily;
        }
      } else {
        nodeMap.set(canonicalId, {
          id: canonicalId,
          gender: gp.person.gender,
          birthDay: gp.person.birthDay,
          birthYear: gp.person.birthYear,
          genealogyIds: [gp.genealogyId],
          birthMonth: gp.person.birthMonth,
          generationIndex: gp.generationIndex,
          birthOrderInFamily: gp.birthOrderInFamily,
          fullName: gp.localName || gp.person.fullName,
        });
      }
    }

    const rawEdges = [
      ...pcEdges
        .filter(
          (e) => nodeMap.has(findCanonical(e.parentId)) && nodeMap.has(findCanonical(e.childId)),
        )
        .map((e) => ({
          id: e.id,
          status: e.status,
          subType: e.relationType,
          birthOrder: e.birthOrder,
          marriageId: e.marriageId,
          genealogyId: e.genealogyId,
          bId: findCanonical(e.childId),
          kind: 'PARENT_CHILD' as const,
          aId: findCanonical(e.parentId),
        })),
      ...marriages
        .filter(
          (m) => nodeMap.has(findCanonical(m.personAId)) && nodeMap.has(findCanonical(m.personBId)),
        )
        .map((m) => ({
          id: m.id,
          subType: m.status,
          kind: 'MARRIAGE' as const,
          genealogyId: m.genealogyId,
          status: m.verificationStatus,
          aId: findCanonical(m.personAId),
          bId: findCanonical(m.personBId),
        })),
      ...siblings
        .filter(
          (s) => nodeMap.has(findCanonical(s.personAId)) && nodeMap.has(findCanonical(s.personBId)),
        )
        .map((s) => ({
          id: s.id,
          status: s.status,
          subType: s.siblingType,
          kind: 'SIBLING' as const,
          genealogyId: s.genealogyId,
          aId: findCanonical(s.personAId),
          bId: findCanonical(s.personBId),
        })),
    ];

    const customOverrides: Record<string, KinshipRuleOverride> = {};
    for (const r of ruleOverrides) {
      customOverrides[r.ruleKey] = {
        ruleKey: r.ruleKey,
        callSelf: r.callSelf,
        callTarget: r.callTarget,
        relationLabel: r.relationLabel,
        reverseCallSelf: r.reverseCallSelf,
        reverseCallTarget: r.reverseCallTarget,
        source: `Quy tắc gia phả (${r.ruleKey})`,
        reverseRelationLabel: r.reverseRelationLabel,
      };
    }

    const resolvedRegionCode =
      dto.regionCode ??
      (genealogyMeta?.defaultRuleSet?.code as undefined | 'vi-north' | 'vi-south' | 'vi-central') ??
      'vi-north';

    const canonicalA = findCanonical(dto.personAId);
    const canonicalB = findCanonical(dto.personBId);
    const graph = buildKinshipGraph([...nodeMap.values()], rawEdges, scopeIds);
    const result = this.resolver.resolve(graph, canonicalA, canonicalB, {
      regionCode: resolvedRegionCode,
      ruleOverrides: Object.keys(customOverrides).length ? customOverrides : undefined,
    });
    result.personAId = dto.personAId;
    result.personBId = dto.personBId;

    if (nodeMap.has(canonicalA) && nodeMap.has(canonicalB)) {
      await this.prisma.kinshipQueryHistory
        .create({
          data: {
            userId,
            personAId: dto.personAId,
            personBId: dto.personBId,
            summary: result.explanation,
            confidence: result.confidence,
            genealogyId: dto.genealogyId ?? null,
          },
        })
        .catch(() => undefined);
    }

    return result;
  }
}
