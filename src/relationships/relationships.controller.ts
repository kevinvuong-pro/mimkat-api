import { Get, Body, Post, Param, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  AddEvidenceDto,
  CreateSiblingDto,
  CreateMarriageDto,
  CreateParentChildDto,
} from '@/relationships/dto/relationship.dto';
import { CurrentUser, type UserPayload } from '@/common/decorators';
import { RelationshipsService } from '@/relationships/relationships.service';

@Controller('relationships')
export class RelationshipsController {
  constructor(private readonly relationshipsService: RelationshipsService) {}

  @Post('parent-child')
  createParentChild(@CurrentUser() user: UserPayload, @Body() dto: CreateParentChildDto) {
    return this.relationshipsService.createParentChild(user.id, dto);
  }

  @Post('marriages')
  createMarriage(@CurrentUser() user: UserPayload, @Body() dto: CreateMarriageDto) {
    return this.relationshipsService.createMarriage(user.id, dto);
  }

  @Post('siblings')
  createSibling(@CurrentUser() user: UserPayload, @Body() dto: CreateSiblingDto) {
    return this.relationshipsService.createSibling(user.id, dto);
  }

  @Post('evidences')
  addEvidence(@CurrentUser() user: UserPayload, @Body() dto: AddEvidenceDto) {
    return this.relationshipsService.addEvidence(user.id, dto);
  }

  @Get('genealogy/:genealogyId')
  listByGenealogy(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
  ) {
    return this.relationshipsService.listByGenealogy(user.id, genealogyId);
  }
}
