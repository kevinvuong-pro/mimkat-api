import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';

import { RbacModule } from '@/rbac/rbac.module';
import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { ChatController } from '@/chat/chat.controller';
import { PresenceService } from '@/chat/presence.service';

@Module({
  controllers: [ChatController],
  exports: [ChatGateway, PresenceService],
  imports: [RbacModule, JwtModule.register({})],
  providers: [ChatGateway, ChatService, PresenceService],
})
export class ChatModule {}
