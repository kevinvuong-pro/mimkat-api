import { Module } from '@nestjs/common';

import { ChatModule } from '@/chat/chat.module';
import { RbacModule } from '@/rbac/rbac.module';
import {
  NotificationsController,
  AdminNotificationsController,
} from '@/notifications/notifications.controller';
import { NotificationsService } from '@/notifications/notifications.service';
import { FirebaseMessagingService } from '@/notifications/firebase-messaging.service';

@Module({
  imports: [ChatModule, RbacModule],
  providers: [NotificationsService, FirebaseMessagingService],
  controllers: [NotificationsController, AdminNotificationsController],
})
export class NotificationsModule {}
