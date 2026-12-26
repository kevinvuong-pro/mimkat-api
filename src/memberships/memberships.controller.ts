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
  ReviewMembershipDto,
  UpdateMembershipDto,
  RequestMembershipDto,
} from '@/memberships/dto/membership.dto';
import { MembershipStatus } from '@/generated/prisma/client';
import { MembershipsService } from '@/memberships/memberships.service';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('memberships')
export class MembershipsController {
  constructor(private readonly membershipsService: MembershipsService) {}

  /**
   * Public-to-authenticated directory so newly registered users (with no genealogy yet)
   * can find a genealogy/branch and submit a join request. Exposes no person/tree data.
   */
  @Get('discover')
  discover(@CurrentUser() user: UserPayload, @Query('search') search?: string) {
    return this.membershipsService.discoverGenealogies(user.id, search);
  }

  @Get('my')
  listMy(@CurrentUser() user: UserPayload) {
    return this.membershipsService.listMyMemberships(user.id);
  }

  @Post('request')
  @RequirePermission('memberships', 'request')
  requestJoin(@CurrentUser() user: UserPayload, @Body() dto: RequestMembershipDto) {
    return this.membershipsService.requestJoin(user.id, dto);
  }

  @Delete(':id/cancel')
  cancelMyRequest(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.membershipsService.cancelMyRequest(user.id, id);
  }

  @Get('genealogy/:genealogyId')
  @RequirePermission('memberships', 'read')
  listByGenealogy(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query('status') status?: MembershipStatus,
    @Query('branchId') branchId?: string,
  ) {
    return this.membershipsService.listByGenealogy(user.id, genealogyId, { status, branchId });
  }

  @Post(':id/approve')
  @RequirePermission('memberships', 'review')
  approve(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ReviewMembershipDto,
  ) {
    return this.membershipsService.reviewMembership(user.id, id, 'APPROVED', dto);
  }

  @Post(':id/reject')
  @RequirePermission('memberships', 'review')
  reject(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: ReviewMembershipDto,
  ) {
    return this.membershipsService.reviewMembership(user.id, id, 'REJECTED', dto);
  }

  @Patch(':id')
  @RequirePermission('memberships', 'manage')
  update(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateMembershipDto,
  ) {
    return this.membershipsService.updateMembership(user.id, id, dto);
  }

  @Delete(':id')
  @RequirePermission('memberships', 'manage')
  remove(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.membershipsService.removeMembership(user.id, id);
  }
}
