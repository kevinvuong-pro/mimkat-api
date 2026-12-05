import { JwtModule } from '@nestjs/jwt';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { RbacModule } from '@/rbac/rbac.module';
import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { RbacGuard } from '@/common/guards/rbac.guard';
import { ChatController } from '@/chat/chat.controller';
import { PresenceService } from '@/chat/presence.service';

@Module({
  controllers: [ChatController],
  exports: [ChatService, ChatGateway, PresenceService],
  imports: [RbacModule, ConfigModule, JwtModule.register({})],
  providers: [RbacGuard, ChatGateway, ChatService, PresenceService],
})
export class ChatModule {}
