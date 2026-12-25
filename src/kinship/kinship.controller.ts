import { Get, Body, Post, Param, Controller, ParseUUIDPipe } from '@nestjs/common';
import { IsIn, IsInt, IsUUID, IsString, IsBoolean, MaxLength, IsOptional } from 'class-validator';

import { KinshipService } from '@/kinship/kinship.service';
import { CurrentUser, type UserPayload } from '@/common/decorators';

class ResolveKinshipDto {
  @IsUUID()
  personAId: string;

  @IsUUID()
  personBId: string;

  @IsOptional()
  @IsUUID()
  genealogyId?: string;

  @IsOptional()
  @IsBoolean()
  includeCrossGenealogy?: boolean;

  @IsOptional()
  @IsIn(['vi-north', 'vi-central', 'vi-south'])
  regionCode?: 'vi-north' | 'vi-south' | 'vi-central';
}

class UpsertGenealogyKinshipRuleDto {
  @IsString()
  @MaxLength(80)
  ruleKey: string;

  @IsString()
  @MaxLength(150)
  relationLabel: string;

  @IsString()
  @MaxLength(80)
  callTarget: string;

  @IsString()
  @MaxLength(80)
  callSelf: string;

  @IsString()
  @MaxLength(150)
  reverseRelationLabel: string;

  @IsString()
  @MaxLength(80)
  reverseCallTarget: string;

  @IsString()
  @MaxLength(80)
  reverseCallSelf: string;

  @IsOptional()
  @IsString()
  lineageSide?: string;

  @IsOptional()
  @IsInt()
  generationDelta?: number;
}

@Controller('kinship')
export class KinshipController {
  constructor(private readonly kinshipService: KinshipService) {}

  @Post('resolve')
  resolve(@CurrentUser() user: UserPayload, @Body() dto: ResolveKinshipDto) {
    return this.kinshipService.resolve(user.id, dto);
  }

  @Get('rulesets')
  listRuleSets() {
    return this.kinshipService.listRuleSets();
  }

  @Get('genealogy/:genealogyId/rules')
  listGenealogyRules(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
  ) {
    return this.kinshipService.listGenealogyRules(user.id, genealogyId);
  }

  @Post('genealogy/:genealogyId/rules')
  upsertGenealogyRule(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Body() dto: UpsertGenealogyKinshipRuleDto,
  ) {
    return this.kinshipService.upsertGenealogyRule(user.id, genealogyId, dto);
  }
}
