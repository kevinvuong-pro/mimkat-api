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
  CreateApprovalRequestDto,
  ReviewApprovalRequestDto,
  UpdateApprovalRequestDto,
} from '@/approvals/dto/approval.dto';
import { ApprovalStatus } from '@/generated/prisma/client';
import { ApprovalsService } from '@/approvals/approvals.service';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly approvalsService: ApprovalsService) {}

  @Post()
  @RequirePermission('approvals', 'create')
  create(@CurrentUser() user: UserPayload, @Body() dto: CreateApprovalRequestDto) {
    return this.approvalsService.createRequest(user.id, dto);
  }

  @Get()
  @RequirePermission('approvals', 'read')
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

  @Patch(':id')
  @RequirePermission('approvals', 'create')
  update(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateApprovalRequestDto,
  ) {
    return this.approvalsService.update(user.id, id, dto);
  }

  @Delete(':id')
  @RequirePermission('approvals', 'create')
  remove(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.approvalsService.remove(user.id, id);
  }

  @Post(':id/approve')
  @RequirePermission('approvals', 'review')
  approve(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ReviewApprovalRequestDto,
  ) {
    return this.approvalsService.review(user.id, id, 'APPROVED', dto);
  }

  @Post(':id/reject')
  @RequirePermission('approvals', 'review')
  reject(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ReviewApprovalRequestDto,
  ) {
    return this.approvalsService.review(user.id, id, 'REJECTED', dto);
  }

  @Post(':id/cancel')
  @RequirePermission('approvals', 'create')
  cancel(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.approvalsService.cancel(user.id, id);
  }
}
