import {
  Get,
  Body,
  Post,
  Param,
  Patch,
  Query,
  Delete,
  UseGuards,
  Controller,
  ParseUUIDPipe,
} from '@nestjs/common';

import { RbacGuard } from '@/common/guards/rbac.guard';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { RevokeFcmTokenDto } from '@/notifications/dto/revoke-fcm-token.dto';
import { NotificationsService } from '@/notifications/notifications.service';
import { RegisterFcmTokenDto } from '@/notifications/dto/register-fcm-token.dto';
import { CreateNotificationDto } from '@/notifications/dto/create-notification.dto';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('notifications')
@UseGuards(RbacGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post('devices')
  @RequirePermission('notifications', 'manage_devices')
  registerToken(@CurrentUser() user: UserPayload, @Body() dto: RegisterFcmTokenDto) {
    return this.notificationsService.registerToken(user.id, user.sessionId, dto);
  }

  @Delete('devices')
  @RequirePermission('notifications', 'manage_devices')
  revokeToken(@CurrentUser() user: UserPayload, @Body() dto: RevokeFcmTokenDto) {
    return this.notificationsService.revokeToken(user.id, dto.token);
  }

  @Get()
  @RequirePermission('notifications', 'read')
  list(
    @CurrentUser() user: UserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('unreadOnly') unreadOnly?: string,
  ) {
    return this.notificationsService.listNotifications(
      user.id,
      getPaginationParams(page, limit),
      unreadOnly === 'true',
    );
  }

  @Get('unread-count')
  @RequirePermission('notifications', 'read')
  async unreadCount(@CurrentUser() user: UserPayload) {
    return this.notificationsService.getUnreadNotificationCount(user.id);
  }

  @Patch(':notificationId/read')
  @RequirePermission('notifications', 'read')
  markRead(
    @CurrentUser() user: UserPayload,
    @Param('notificationId', new ParseUUIDPipe({ version: '4' })) notificationId: string,
  ) {
    return this.notificationsService.markNotificationRead(user.id, notificationId);
  }
}

@Controller('admin/notifications')
@UseGuards(RbacGuard)
export class AdminNotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post()
  @RequirePermission('notifications', 'create')
  create(@CurrentUser() user: UserPayload, @Body() dto: CreateNotificationDto) {
    return this.notificationsService.createForUsers(user.id, dto);
  }
}
