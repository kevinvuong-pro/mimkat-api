import {
  Get,
  Body,
  Post,
  Param,
  Patch,
  Query,
  Delete,
  Controller,
  ParseUUIDPipe,
} from '@nestjs/common';

import {
  CreateMarriageDto,
  UpdateMarriageDto,
  CreateGenealogyDto,
  UpdateGenealogyDto,
  CreateParentChildDto,
  UpdateParentChildDto,
  AddGenealogyPersonDto,
  UpdateGenealogyPersonDto,
} from '@/genealogies/dto/genealogy.dto';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { GenealogiesService } from '@/genealogies/genealogies.service';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('genealogies')
export class GenealogiesController {
  constructor(private readonly genealogiesService: GenealogiesService) {}

  @Post()
  @RequirePermission('genealogies', 'create')
  create(@CurrentUser() user: UserPayload, @Body() dto: CreateGenealogyDto) {
    return this.genealogiesService.create(user.id, dto);
  }

  @Get()
  @RequirePermission('genealogies', 'read')
  findAll(
    @CurrentUser() user: UserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    return this.genealogiesService.findAll(user.id, getPaginationParams(page, limit), search);
  }

  @Get(':id')
  @RequirePermission('genealogies', 'read')
  findOne(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.genealogiesService.findOne(user.id, id);
  }

  @Patch(':id')
  @RequirePermission('genealogies', 'update')
  update(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateGenealogyDto,
  ) {
    return this.genealogiesService.update(user.id, id, dto);
  }

  @Delete(':id')
  @RequirePermission('genealogies', 'delete')
  remove(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.genealogiesService.remove(user.id, id);
  }

  @Post(':id/persons')
  @RequirePermission('genealogies', 'update')
  addPerson(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: AddGenealogyPersonDto,
  ) {
    return this.genealogiesService.addPerson(user.id, id, dto);
  }

  @Get(':id/persons/:personId')
  @RequirePermission('genealogies', 'read')
  getPerson(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
  ) {
    return this.genealogiesService.getPerson(user.id, id, personId);
  }

  @Patch(':id/persons/:personId')
  @RequirePermission('genealogies', 'update')
  updatePerson(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
    @Body() dto: UpdateGenealogyPersonDto,
  ) {
    return this.genealogiesService.updatePerson(user.id, id, personId, dto);
  }

  @Delete(':id/persons/:personId')
  @RequirePermission('genealogies', 'delete')
  removePerson(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
  ) {
    return this.genealogiesService.removePerson(user.id, id, personId);
  }

  @Get(':id/persons')
  @RequirePermission('genealogies', 'read')
  listPersons(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('generationIndex') generationIndex?: string,
    @Query('search') search?: string,
  ) {
    const gen =
      generationIndex !== undefined && generationIndex !== '' ? Number(generationIndex) : undefined;
    return this.genealogiesService.listPersons(user.id, id, getPaginationParams(page, limit), {
      search,
      generationIndex: Number.isInteger(gen) ? gen : undefined,
    });
  }

  // --- Marriages (admin direct management) ---
  @Post(':id/marriages')
  @RequirePermission('relationships', 'create')
  createMarriage(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: CreateMarriageDto,
  ) {
    return this.genealogiesService.createMarriage(user.id, id, dto);
  }

  @Patch(':id/marriages/:marriageId')
  @RequirePermission('relationships', 'update')
  updateMarriage(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('marriageId', new ParseUUIDPipe({ version: '4' })) marriageId: string,
    @Body() dto: UpdateMarriageDto,
  ) {
    return this.genealogiesService.updateMarriage(user.id, id, marriageId, dto);
  }

  @Delete(':id/marriages/:marriageId')
  @RequirePermission('relationships', 'delete')
  deleteMarriage(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('marriageId', new ParseUUIDPipe({ version: '4' })) marriageId: string,
  ) {
    return this.genealogiesService.deleteMarriage(user.id, id, marriageId);
  }

  // --- Parent-Child relationships (admin direct management) ---
  @Post(':id/parent-child')
  @RequirePermission('relationships', 'create')
  createParentChild(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: CreateParentChildDto,
  ) {
    return this.genealogiesService.createParentChild(user.id, id, dto);
  }

  @Patch(':id/parent-child/:relationshipId')
  @RequirePermission('relationships', 'update')
  updateParentChild(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('relationshipId', new ParseUUIDPipe({ version: '4' })) relationshipId: string,
    @Body() dto: UpdateParentChildDto,
  ) {
    return this.genealogiesService.updateParentChild(user.id, id, relationshipId, dto);
  }

  @Delete(':id/parent-child/:relationshipId')
  @RequirePermission('relationships', 'delete')
  deleteParentChild(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('relationshipId', new ParseUUIDPipe({ version: '4' })) relationshipId: string,
  ) {
    return this.genealogiesService.deleteParentChild(user.id, id, relationshipId);
  }
}
