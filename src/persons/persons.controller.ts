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
  CreatePersonDto,
  UpdatePersonDto,
  LinkUserPersonDto,
  ProposeIdentityLinkDto,
} from '@/persons/dto/person.dto';
import { PersonsService } from '@/persons/persons.service';
import { CurrentUser, type UserPayload } from '@/common/decorators';
import { getPaginationParams } from '@/common/utils/pagination.util';

@Controller('persons')
export class PersonsController {
  constructor(private readonly personsService: PersonsService) {}

  @Post()
  create(@CurrentUser() user: UserPayload, @Body() dto: CreatePersonDto) {
    return this.personsService.create(user.id, dto);
  }

  @Get()
  findAll(
    @CurrentUser() user: UserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    return this.personsService.findAll(user.id, getPaginationParams(page, limit), search);
  }

  @Get('identity-links')
  listIdentityLinks(@CurrentUser() user: UserPayload) {
    return this.personsService.listIdentityLinks(user.id);
  }

  @Post('identity-links')
  proposeIdentityLink(@CurrentUser() user: UserPayload, @Body() dto: ProposeIdentityLinkDto) {
    return this.personsService.proposeIdentityLink(user.id, dto);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.personsService.findOne(user.id, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdatePersonDto,
  ) {
    return this.personsService.update(user.id, id, dto);
  }

  @Delete(':id')
  remove(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query('reason') reason?: string,
  ) {
    return this.personsService.softDelete(user.id, id, reason);
  }

  @Post(':id/link-user')
  linkUser(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: LinkUserPersonDto,
  ) {
    return this.personsService.linkUser(user.id, id, dto);
  }
}
