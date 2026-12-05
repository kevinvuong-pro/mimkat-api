import { JwtModule } from '@nestjs/jwt';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { ChatController } from '@/chat/chat.controller';
import { PresenceService } from '@/chat/presence.service';

@Module({
  controllers: [ChatController],
  imports: [ConfigModule, JwtModule.register({})],
  exports: [ChatService, ChatGateway, PresenceService],
  providers: [ChatGateway, ChatService, PresenceService],
})
export class ChatModule {}
