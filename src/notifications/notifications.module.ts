import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { ChatModule } from '@/chat/chat.module';
import { RbacModule } from '@/rbac/rbac.module';
import {
  NotificationsController,
  AdminNotificationsController,
} from '@/notifications/notifications.controller';
import { PrismaModule } from '@/prisma/prisma.module';
import { RbacGuard } from '@/common/guards/rbac.guard';
import { NotificationsService } from '@/notifications/notifications.service';
import { FirebaseMessagingService } from '@/notifications/firebase-messaging.service';

@Module({
  imports: [ChatModule, RbacModule, ConfigModule, PrismaModule],
  controllers: [NotificationsController, AdminNotificationsController],
  providers: [RbacGuard, NotificationsService, FirebaseMessagingService],
})
export class NotificationsModule {}
