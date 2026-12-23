import { Injectable } from '@nestjs/common';

import type {
  KinshipConfidence,
  KinshipRuleOverride,
  KinshipResolutionResult,
} from '@/kinship/kinship.types';
import { PrismaService } from '@/prisma/prisma.service';
import { KinshipResolver } from '@/kinship/kinship-engine';
import { REGIONAL_RULESETS } from '@/kinship/regional-rules';
import { buildKinshipGraph } from '@/kinship/relationship-path-finder';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

export interface ResolveKinshipQueryDto {
  personAId: string;
  personBId: string;
  genealogyId?: string;
  includeCrossGenealogy?: boolean;
  regionCode?: 'vi-north' | 'vi-south' | 'vi-central';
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
        dto.genealogyId
          ? this.prisma.kinshipRule.findMany({
              where: {
                isActive: true,
                ruleSet: { isActive: true, genealogyId: dto.genealogyId },
              },
            })
          : Promise.resolve([]),
        dto.genealogyId && !dto.regionCode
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

    for (const gp of profiles) {
      const existing = nodeMap.get(gp.personId);
      if (existing) {
        if (!existing.genealogyIds.includes(gp.genealogyId)) {
          existing.genealogyIds.push(gp.genealogyId);
        }
      } else {
        nodeMap.set(gp.personId, {
          id: gp.personId,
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
      ...pcEdges.map((e) => ({
        id: e.id,
        bId: e.childId,
        aId: e.parentId,
        subType: e.relationType,
        birthOrder: e.birthOrder,
        marriageId: e.marriageId,
        genealogyId: e.genealogyId,
        kind: 'PARENT_CHILD' as const,
        status: e.status as KinshipConfidence,
      })),
      ...marriages.map((m) => ({
        id: m.id,
        aId: m.personAId,
        bId: m.personBId,
        subType: m.status,
        kind: 'MARRIAGE' as const,
        genealogyId: m.genealogyId,
        status: m.verificationStatus as KinshipConfidence,
      })),
      ...siblings.map((s) => ({
        id: s.id,
        aId: s.personAId,
        bId: s.personBId,
        subType: s.siblingType,
        kind: 'SIBLING' as const,
        genealogyId: s.genealogyId,
        status: s.status as KinshipConfidence,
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

    const graph = buildKinshipGraph([...nodeMap.values()], rawEdges, scopeIds);
    const result = this.resolver.resolve(graph, dto.personAId, dto.personBId, {
      regionCode: resolvedRegionCode,
      ruleOverrides: Object.keys(customOverrides).length ? customOverrides : undefined,
    });

    if (nodeMap.has(dto.personAId) && nodeMap.has(dto.personBId)) {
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
