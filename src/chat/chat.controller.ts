import { Get, Post, Body, Patch, Param, Query, Delete, Controller } from '@nestjs/common';

import {
  SendChatMessageDto,
  AddConversationMembersDto,
  CreateGroupConversationDto,
  UpdateGroupConversationDto,
  CreateDirectConversationDto,
} from '@/chat/dto/chat.dto';
import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { CurrentUser, type UserPayload } from '@/common/decorators';
import { getPaginationParams } from '@/common/utils/pagination.util';

@Controller('chat')
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly chatGateway: ChatGateway,
  ) {}

  @Get('conversations')
  listConversations(
    @CurrentUser() user: UserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.chatService.listConversations(
      user.id,
      getPaginationParams(Number(page), Number(limit)),
    );
  }

  @Get('users')
  searchUsers(
    @CurrentUser() user: UserPayload,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.chatService.searchUsers(
      user.id,
      search,
      getPaginationParams(Number(page), Number(limit)),
    );
  }

  @Get('ice-servers')
  getIceServers() {
    return this.chatService.getIceServers();
  }

  @Post('conversations/direct')
  createDirectConversation(
    @CurrentUser() user: UserPayload,
    @Body() dto: CreateDirectConversationDto,
  ) {
    return this.chatService.createDirectConversation(user.id, dto.targetUserId);
  }

  @Post('conversations/groups')
  createGroupConversation(
    @CurrentUser() user: UserPayload,
    @Body() dto: CreateGroupConversationDto,
  ) {
    return this.chatService.createGroupConversation(user.id, dto);
  }

  @Patch('conversations/:conversationId')
  updateGroupConversation(
    @CurrentUser() user: UserPayload,
    @Param('conversationId') conversationId: string,
    @Body() dto: UpdateGroupConversationDto,
  ) {
    return this.chatService.updateGroupConversation(user.id, conversationId, dto.title);
  }

  @Post('conversations/:conversationId/members')
  addMembers(
    @CurrentUser() user: UserPayload,
    @Param('conversationId') conversationId: string,
    @Body() dto: AddConversationMembersDto,
  ) {
    return this.chatService.addMembers(user.id, conversationId, dto.memberIds);
  }

  @Delete('conversations/:conversationId/members/:memberId')
  async removeMember(
    @CurrentUser() user: UserPayload,
    @Param('conversationId') conversationId: string,
    @Param('memberId') memberId: string,
  ) {
    const result = await this.chatService.removeMember(user.id, conversationId, memberId);
    this.chatGateway.removeUserFromConversation(conversationId, memberId);
    return result;
  }

  @Delete('conversations/:conversationId')
  async deleteGroupConversation(
    @CurrentUser() user: UserPayload,
    @Param('conversationId') conversationId: string,
  ) {
    const { memberIds, ...result } = await this.chatService.deleteGroupConversation(
      user.id,
      conversationId,
    );
    this.chatGateway.publishConversationDeleted(conversationId, memberIds);
    return result;
  }

  @Get('conversations/:conversationId/messages')
  listMessages(
    @CurrentUser() user: UserPayload,
    @Param('conversationId') conversationId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.chatService.listMessages(
      user.id,
      conversationId,
      getPaginationParams(Number(page), Number(limit)),
    );
  }

  @Post('conversations/:conversationId/messages')
  async sendMessage(
    @CurrentUser() user: UserPayload,
    @Param('conversationId') conversationId: string,
    @Body() dto: SendChatMessageDto,
  ) {
    const message = await this.chatService.sendMessage(user.id, conversationId, dto.content);
    this.chatGateway.publishMessage(message);
    return message;
  }

  @Patch('conversations/:conversationId/read')
  markRead(@CurrentUser() user: UserPayload, @Param('conversationId') conversationId: string) {
    return this.chatService.markRead(user.id, conversationId);
  }
}
