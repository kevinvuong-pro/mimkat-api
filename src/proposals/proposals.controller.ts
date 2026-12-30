import {
  Get,
  Body,
  Post,
  Param,
  Query,
  Delete,
  HttpCode,
  Controller,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';

import {
  CreateProposalDto,
  QueryProposalsDto,
  ReviewProposalDto,
} from '@/proposals/dto/proposal.dto';
import { ProposalsService } from '@/proposals/proposals.service';
import { CurrentUser, type UserPayload } from '@/common/decorators';
import { getPaginationParams } from '@/common/utils/pagination.util';

@Controller('genealogies/:genealogyId/proposals')
export class ProposalsController {
  constructor(private readonly proposalsService: ProposalsService) {}

  @Post()
  submit(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Body() dto: CreateProposalDto,
  ) {
    return this.proposalsService.submit(genealogyId, user.id, dto);
  }

  @Get()
  list(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query() query: QueryProposalsDto,
  ) {
    return this.proposalsService.list(
      genealogyId,
      user.id,
      getPaginationParams(query.page, query.limit),
      {
        type: query.type,
        status: query.status,
        mineOnly: query.mineOnly === 'true',
      },
    );
  }

  @Get(':proposalId')
  getById(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('proposalId', new ParseUUIDPipe({ version: '4' })) proposalId: string,
  ) {
    return this.proposalsService.getById(genealogyId, proposalId, user.id);
  }

  @Delete(':proposalId')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('proposalId', new ParseUUIDPipe({ version: '4' })) proposalId: string,
  ) {
    return this.proposalsService.cancel(genealogyId, proposalId, user.id);
  }

  @Post(':proposalId/review')
  @HttpCode(HttpStatus.OK)
  review(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('proposalId', new ParseUUIDPipe({ version: '4' })) proposalId: string,
    @Body() dto: ReviewProposalDto,
  ) {
    return this.proposalsService.review(genealogyId, proposalId, user.id, dto);
  }
}
