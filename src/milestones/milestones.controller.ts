import {
  Get,
  Body,
  Post,
  Param,
  Patch,
  Query,
  Delete,
  HttpCode,
  Controller,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';

import {
  CreateMilestoneDto,
  QueryMilestonesDto,
  UpdateMilestoneDto,
} from '@/milestones/dto/milestone.dto';
import { CurrentUser, type UserPayload } from '@/common/decorators';
import { MilestonesService } from '@/milestones/milestones.service';
import { getPaginationParams } from '@/common/utils/pagination.util';

@Controller('genealogies/:genealogyId/milestones')
export class MilestonesController {
  constructor(private readonly milestonesService: MilestonesService) {}

  @Get()
  list(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query() query: QueryMilestonesDto,
  ) {
    return this.milestonesService.list(
      genealogyId,
      user.id,
      getPaginationParams(query.page, query.limit),
      {
        type: query.type,
        search: query.search,
        personId: query.personId,
      },
    );
  }

  @Post()
  create(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Body() dto: CreateMilestoneDto,
  ) {
    return this.milestonesService.create(genealogyId, user.id, dto);
  }

  @Patch(':milestoneId')
  update(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('milestoneId', new ParseUUIDPipe({ version: '4' })) milestoneId: string,
    @Body() dto: UpdateMilestoneDto,
  ) {
    return this.milestonesService.update(genealogyId, milestoneId, user.id, dto);
  }

  @Delete(':milestoneId')
  @HttpCode(HttpStatus.OK)
  remove(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('milestoneId', new ParseUUIDPipe({ version: '4' })) milestoneId: string,
  ) {
    return this.milestonesService.remove(genealogyId, milestoneId, user.id);
  }
}
