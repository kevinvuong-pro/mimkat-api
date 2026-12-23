import { Get, Body, Post, Param, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import { ApprovalStatus } from '@/generated/prisma/client';
import { ApprovalsService } from '@/approvals/approvals.service';
import { CurrentUser, type UserPayload } from '@/common/decorators';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { CreateApprovalRequestDto, ReviewApprovalRequestDto } from '@/approvals/dto/approval.dto';

@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly approvalsService: ApprovalsService) {}

  @Post()
  create(@CurrentUser() user: UserPayload, @Body() dto: CreateApprovalRequestDto) {
    return this.approvalsService.createRequest(user.id, dto);
  }

  @Get()
  list(
    @CurrentUser() user: UserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('genealogyId') genealogyId?: string,
    @Query('status') status?: ApprovalStatus,
    @Query('mineOnly') mineOnly?: string,
  ) {
    return this.approvalsService.list(user.id, getPaginationParams(page, limit), {
      status,
      genealogyId,
      mineOnly: mineOnly === 'true',
    });
  }

  @Post(':id/approve')
  approve(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ReviewApprovalRequestDto,
  ) {
    return this.approvalsService.review(user.id, id, 'APPROVED', dto);
  }

  @Post(':id/reject')
  reject(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ReviewApprovalRequestDto,
  ) {
    return this.approvalsService.review(user.id, id, 'REJECTED', dto);
  }

  @Post(':id/cancel')
  cancel(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.approvalsService.cancel(user.id, id);
  }
}
