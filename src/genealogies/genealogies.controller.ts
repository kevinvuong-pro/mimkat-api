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
  CreateBranchDto,
  UpdateBranchDto,
  CreateGenealogyDto,
  UpdateGenealogyDto,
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

  @Post(':id/branches')
  @RequirePermission('genealogies', 'update')
  createBranch(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: CreateBranchDto,
  ) {
    return this.genealogiesService.createBranch(user.id, id, dto);
  }

  @Get(':id/branches')
  @RequirePermission('genealogies', 'read')
  listBranches(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.genealogiesService.listBranches(user.id, id);
  }

  @Patch(':id/branches/:branchId')
  @RequirePermission('genealogies', 'update')
  updateBranch(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Body() dto: UpdateBranchDto,
  ) {
    return this.genealogiesService.updateBranch(user.id, id, branchId, dto);
  }

  @Delete(':id/branches/:branchId')
  @RequirePermission('genealogies', 'delete')
  deleteBranch(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
  ) {
    return this.genealogiesService.deleteBranch(user.id, id, branchId);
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
    @Query('branchId') branchId?: string,
    @Query('generationIndex') generationIndex?: string,
    @Query('search') search?: string,
  ) {
    const gen =
      generationIndex !== undefined && generationIndex !== '' ? Number(generationIndex) : undefined;
    return this.genealogiesService.listPersons(user.id, id, getPaginationParams(page, limit), {
      search,
      branchId,
      generationIndex: Number.isInteger(gen) ? gen : undefined,
    });
  }
}
