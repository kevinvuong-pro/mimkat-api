import { Get, Body, Post, Param, Patch, Delete, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  AddEvidenceDto,
  CreateSiblingDto,
  CreateMarriageDto,
  UpdateMarriageDto,
  CreateParentChildDto,
  UpdateParentChildDto,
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

  @Patch('parent-child/:id')
  updateParentChild(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateParentChildDto,
  ) {
    return this.relationshipsService.updateParentChild(user.id, id, dto);
  }

  @Delete('parent-child/:id')
  deleteParentChild(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.relationshipsService.deleteParentChild(user.id, id);
  }

  @Post('marriages')
  createMarriage(@CurrentUser() user: UserPayload, @Body() dto: CreateMarriageDto) {
    return this.relationshipsService.createMarriage(user.id, dto);
  }

  @Patch('marriages/:id')
  updateMarriage(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateMarriageDto,
  ) {
    return this.relationshipsService.updateMarriage(user.id, id, dto);
  }

  @Delete('marriages/:id')
  deleteMarriage(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.relationshipsService.deleteMarriage(user.id, id);
  }

  @Post('siblings')
  createSibling(@CurrentUser() user: UserPayload, @Body() dto: CreateSiblingDto) {
    return this.relationshipsService.createSibling(user.id, dto);
  }

  @Delete('siblings/:id')
  deleteSibling(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.relationshipsService.deleteSibling(user.id, id);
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
