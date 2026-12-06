import { JwtModule } from '@nestjs/jwt';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { ChatController } from '@/chat/chat.controller';

@Module({
  exports: [ChatService],
  controllers: [ChatController],
  providers: [ChatGateway, ChatService],
  imports: [ConfigModule, JwtModule.register({})],
})
export class ChatModule {}
