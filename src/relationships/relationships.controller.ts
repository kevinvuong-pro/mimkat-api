import { Get, Body, Post, Param, Patch, Delete, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  AddEvidenceDto,
  CreateSiblingDto,
  CreateMarriageDto,
  UpdateMarriageDto,
  CreateParentChildDto,
  UpdateParentChildDto,
} from '@/relationships/dto/relationship.dto';
import { RelationshipsService } from '@/relationships/relationships.service';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('relationships')
export class RelationshipsController {
  constructor(private readonly relationshipsService: RelationshipsService) {}

  @Post('parent-child')
  @RequirePermission('relationships', 'create')
  createParentChild(@CurrentUser() user: UserPayload, @Body() dto: CreateParentChildDto) {
    return this.relationshipsService.createParentChild(user.id, dto);
  }

  @Patch('parent-child/:id')
  @RequirePermission('relationships', 'update')
  updateParentChild(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateParentChildDto,
  ) {
    return this.relationshipsService.updateParentChild(user.id, id, dto);
  }

  @Delete('parent-child/:id')
  @RequirePermission('relationships', 'delete')
  deleteParentChild(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.relationshipsService.deleteParentChild(user.id, id);
  }

  @Post('marriages')
  @RequirePermission('relationships', 'create')
  createMarriage(@CurrentUser() user: UserPayload, @Body() dto: CreateMarriageDto) {
    return this.relationshipsService.createMarriage(user.id, dto);
  }

  @Patch('marriages/:id')
  @RequirePermission('relationships', 'update')
  updateMarriage(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateMarriageDto,
  ) {
    return this.relationshipsService.updateMarriage(user.id, id, dto);
  }

  @Delete('marriages/:id')
  @RequirePermission('relationships', 'delete')
  deleteMarriage(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.relationshipsService.deleteMarriage(user.id, id);
  }

  @Post('siblings')
  @RequirePermission('relationships', 'create')
  createSibling(@CurrentUser() user: UserPayload, @Body() dto: CreateSiblingDto) {
    return this.relationshipsService.createSibling(user.id, dto);
  }

  @Delete('siblings/:id')
  @RequirePermission('relationships', 'delete')
  deleteSibling(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.relationshipsService.deleteSibling(user.id, id);
  }

  @Post('evidences')
  @RequirePermission('relationships', 'create')
  addEvidence(@CurrentUser() user: UserPayload, @Body() dto: AddEvidenceDto) {
    return this.relationshipsService.addEvidence(user.id, dto);
  }

  @Get('genealogy/:genealogyId')
  @RequirePermission('relationships', 'read')
  listByGenealogy(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
  ) {
    return this.relationshipsService.listByGenealogy(user.id, genealogyId);
  }
}
