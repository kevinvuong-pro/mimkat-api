import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';

import { RbacModule } from '@/rbac/rbac.module';
import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { ChatController } from '@/chat/chat.controller';
import { PresenceService } from '@/chat/presence.service';

@Module({
  controllers: [ChatController],
  exports: [ChatService, ChatGateway, PresenceService],
  providers: [ChatGateway, ChatService, PresenceService],
  imports: [RbacModule, ConfigModule, JwtModule.register({})],
})
export class ChatModule {}
