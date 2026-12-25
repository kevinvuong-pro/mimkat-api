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
  GrantBranchAccessDto,
  AddGenealogyPersonDto,
  GrantGenealogyAccessDto,
  UpsertGenealogyMemberDto,
} from '@/genealogies/dto/genealogy.dto';
import { CurrentUser, type UserPayload } from '@/common/decorators';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { GenealogiesService } from '@/genealogies/genealogies.service';

@Controller('genealogies')
export class GenealogiesController {
  constructor(private readonly genealogiesService: GenealogiesService) {}

  @Post()
  create(@CurrentUser() user: UserPayload, @Body() dto: CreateGenealogyDto) {
    return this.genealogiesService.create(user.id, dto);
  }

  @Get()
  findAll(
    @CurrentUser() user: UserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    return this.genealogiesService.findAll(user.id, getPaginationParams(page, limit), search);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.genealogiesService.findOne(user.id, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateGenealogyDto,
  ) {
    return this.genealogiesService.update(user.id, id, dto);
  }

  @Post(':id/branches')
  createBranch(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: CreateBranchDto,
  ) {
    return this.genealogiesService.createBranch(user.id, id, dto);
  }

  @Get(':id/branches')
  listBranches(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.genealogiesService.listBranches(user.id, id);
  }

  @Patch(':id/branches/:branchId')
  updateBranch(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Body() dto: UpdateBranchDto,
  ) {
    return this.genealogiesService.updateBranch(user.id, id, branchId, dto);
  }

  @Delete(':id/branches/:branchId')
  deleteBranch(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
  ) {
    return this.genealogiesService.deleteBranch(user.id, id, branchId);
  }

  @Get(':id/branches/:branchId/access')
  listBranchAccess(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
  ) {
    return this.genealogiesService.listBranchAccess(user.id, id, branchId);
  }

  @Post(':id/branches/:branchId/access')
  grantBranchAccess(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Body() dto: GrantBranchAccessDto,
  ) {
    return this.genealogiesService.grantBranchAccess(user.id, id, branchId, dto);
  }

  @Delete(':id/branches/:branchId/access/:userId')
  revokeBranchAccess(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Param('userId', new ParseUUIDPipe({ version: '4' })) targetUserId: string,
  ) {
    return this.genealogiesService.revokeBranchAccess(user.id, id, branchId, targetUserId);
  }

  @Post(':id/persons')
  upsertPerson(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: AddGenealogyPersonDto,
  ) {
    return this.genealogiesService.upsertPerson(user.id, id, dto);
  }

  @Delete(':id/persons/:personId')
  removePerson(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
  ) {
    return this.genealogiesService.removePerson(user.id, id, personId);
  }

  @Get(':id/persons')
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

  @Post(':id/members')
  upsertMember(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpsertGenealogyMemberDto,
  ) {
    return this.genealogiesService.upsertMember(user.id, id, dto);
  }

  @Delete(':id/members/:userId')
  removeMember(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('userId', new ParseUUIDPipe({ version: '4' })) targetUserId: string,
  ) {
    return this.genealogiesService.removeMember(user.id, id, targetUserId);
  }

  @Get(':id/members')
  listMembers(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.genealogiesService.listMembers(user.id, id);
  }

  @Get(':id/access-grants')
  listAccessGrants(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.genealogiesService.listAccessGrants(user.id, id);
  }

  @Post(':id/access-grants')
  grantAccess(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: GrantGenealogyAccessDto,
  ) {
    return this.genealogiesService.grantAccess(user.id, id, dto);
  }

  @Delete(':id/access-grants/:userId')
  revokeAccess(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Param('userId', new ParseUUIDPipe({ version: '4' })) targetUserId: string,
  ) {
    return this.genealogiesService.revokeAccess(user.id, id, targetUserId);
  }
}
