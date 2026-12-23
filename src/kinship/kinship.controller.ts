import { Get, Body, Post, Controller } from '@nestjs/common';
import { IsIn, IsUUID, IsBoolean, IsOptional } from 'class-validator';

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
}
