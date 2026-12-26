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

import { PersonsService } from '@/persons/persons.service';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { CreatePersonDto, UpdatePersonDto } from '@/persons/dto/person.dto';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('persons')
export class PersonsController {
  constructor(private readonly personsService: PersonsService) {}

  @Post()
  @RequirePermission('persons', 'create')
  create(@CurrentUser() user: UserPayload, @Body() dto: CreatePersonDto) {
    return this.personsService.create(user.id, dto);
  }

  @Get()
  @RequirePermission('persons', 'read')
  findAll(
    @CurrentUser() user: UserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    return this.personsService.findAll(user.id, getPaginationParams(page, limit), search);
  }

  @Get(':id')
  @RequirePermission('persons', 'read')
  findOne(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.personsService.findOne(user.id, id);
  }

  @Patch(':id')
  @RequirePermission('persons', 'update')
  update(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdatePersonDto,
  ) {
    return this.personsService.update(user.id, id, dto);
  }

  @Delete(':id')
  @RequirePermission('persons', 'delete')
  remove(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query('reason') reason?: string,
  ) {
    return this.personsService.softDelete(user.id, id, reason);
  }
}
