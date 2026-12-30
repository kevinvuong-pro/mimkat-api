import {
  Get,
  Put,
  Body,
  Post,
  Param,
  Patch,
  Query,
  Delete,
  HttpCode,
  Controller,
  HttpStatus,
  UploadedFile,
  ParseFilePipe,
  ParseUUIDPipe,
  UseInterceptors,
  FileTypeValidator,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { FileInterceptor } from '@nestjs/platform-express';

import {
  CreateGenealogyDto,
  UpdateGenealogyDto,
  QueryMembershipsDto,
  ReviewMembershipDto,
  CreateJoinRequestDto,
  TransferOwnershipDto,
  QueryMyGenealogiesDto,
  QueryMyJoinRequestsDto,
  UpdateMembershipRoleDto,
  QueryGenealogyAuditLogsDto,
  QueryDiscoverGenealogiesDto,
} from '@/genealogies/dto/genealogy.dto';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { GenealogiesService } from '@/genealogies/genealogies.service';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';
import { FileSizeByTypeValidator } from '@/common/validators/file-size-by-type.validator';

@Controller('genealogies')
export class GenealogiesController {
  constructor(private readonly genealogiesService: GenealogiesService) {}

  @Get()
  listMine(@CurrentUser() user: UserPayload, @Query() query: QueryMyGenealogiesDto) {
    return this.genealogiesService.listMine(user.id, getPaginationParams(query.page, query.limit), {
      role: query.role,
      search: query.search,
    });
  }

  @Get('discover')
  discover(@CurrentUser() user: UserPayload, @Query() query: QueryDiscoverGenealogiesDto) {
    return this.genealogiesService.discover(
      user.id,
      getPaginationParams(query.page, query.limit),
      query.search,
    );
  }

  @Get('my-requests')
  listMyJoinRequests(@CurrentUser() user: UserPayload, @Query() query: QueryMyJoinRequestsDto) {
    return this.genealogiesService.listMyJoinRequests(
      user.id,
      getPaginationParams(query.page, query.limit),
      query.status,
    );
  }

  @Post()
  @RequirePermission('genealogies', 'create')
  create(@CurrentUser() user: UserPayload, @Body() dto: CreateGenealogyDto) {
    return this.genealogiesService.create(user.id, dto);
  }

  @Get(':genealogyId')
  getById(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
  ) {
    return this.genealogiesService.getById(genealogyId, user.id);
  }

  @Patch(':genealogyId')
  update(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Body() dto: UpdateGenealogyDto,
  ) {
    return this.genealogiesService.update(genealogyId, user.id, dto);
  }

  @Put(':genealogyId/avatar')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        files: 1,
        parts: 12,
        fields: 10,
        fileSize: 5 * 1024 * 1024,
      },
    }),
  )
  @Throttle({ default: { limit: 10, ttl: 3600000 } })
  uploadAvatar(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new FileSizeByTypeValidator({
            defaultMaxSize: 5 * 1024 * 1024,
          }),
          new FileTypeValidator({ fileType: /^image\/(jpeg|png|webp|gif)$/ }),
        ],
      }),
    )
    file: Express.Multer.File,
  ) {
    return this.genealogiesService.uploadAvatar(genealogyId, user.id, file);
  }

  @Delete(':genealogyId')
  @HttpCode(HttpStatus.OK)
  remove(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
  ) {
    return this.genealogiesService.remove(genealogyId, user.id);
  }

  @Post(':genealogyId/transfer-ownership')
  @HttpCode(HttpStatus.OK)
  transferOwnership(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Body() dto: TransferOwnershipDto,
  ) {
    return this.genealogiesService.transferOwnership(genealogyId, user.id, dto);
  }

  // ---- Join Requests & Memberships ----

  @Post(':genealogyId/join-requests')
  requestJoin(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Body() dto: CreateJoinRequestDto,
  ) {
    return this.genealogiesService.requestJoin(genealogyId, user.id, dto);
  }

  @Delete(':genealogyId/join-requests/me')
  @HttpCode(HttpStatus.OK)
  cancelMyJoinRequest(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
  ) {
    return this.genealogiesService.cancelMyJoinRequest(genealogyId, user.id);
  }

  @Get(':genealogyId/members')
  listMembers(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query() query: QueryMembershipsDto,
  ) {
    return this.genealogiesService.listMembers(
      genealogyId,
      user.id,
      getPaginationParams(query.page, query.limit),
      { role: query.role, search: query.search, status: query.status },
    );
  }

  @Delete(':genealogyId/members/me')
  @HttpCode(HttpStatus.OK)
  leaveGenealogy(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
  ) {
    return this.genealogiesService.leaveGenealogy(genealogyId, user.id);
  }

  @Post(':genealogyId/members/:membershipId/review')
  @HttpCode(HttpStatus.OK)
  reviewJoinRequest(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('membershipId', new ParseUUIDPipe({ version: '4' })) membershipId: string,
    @Body() dto: ReviewMembershipDto,
  ) {
    return this.genealogiesService.reviewJoinRequest(genealogyId, membershipId, user.id, dto);
  }

  @Put(':genealogyId/members/:membershipId/role')
  updateMemberRole(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('membershipId', new ParseUUIDPipe({ version: '4' })) membershipId: string,
    @Body() dto: UpdateMembershipRoleDto,
  ) {
    return this.genealogiesService.updateMemberRole(genealogyId, membershipId, user.id, dto);
  }

  @Delete(':genealogyId/members/:membershipId')
  @HttpCode(HttpStatus.OK)
  revokeMember(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('membershipId', new ParseUUIDPipe({ version: '4' })) membershipId: string,
  ) {
    return this.genealogiesService.revokeMember(genealogyId, membershipId, user.id);
  }

  // ---- Audit Logs ----

  @Get(':genealogyId/audit-logs')
  listAuditLogs(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query() query: QueryGenealogyAuditLogsDto,
  ) {
    return this.genealogiesService.listAuditLogs(
      genealogyId,
      user.id,
      getPaginationParams(query.page, query.limit),
      {
        action: query.action,
        entityId: query.entityId,
        entityType: query.entityType,
      },
    );
  }
}
