import {
  Get,
  Body,
  Post,
  Param,
  Patch,
  Query,
  Delete,
  HttpCode,
  Controller,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';

import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { ConversationType } from '@/generated/prisma/client';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { SendChatMessageDto } from '@/chat/dto/send-chat-message.dto';
import { AddConversationMembersDto } from '@/chat/dto/add-conversation-members.dto';
import { CreateGroupConversationDto } from '@/chat/dto/create-group-conversation.dto';
import { UpdateGroupConversationDto } from '@/chat/dto/update-group-conversation.dto';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';
import { CreateDirectConversationDto } from '@/chat/dto/create-direct-conversation.dto';

@Controller('chat')
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly chatGateway: ChatGateway,
  ) {}

  @Get('conversations')
  @RequirePermission('chat', 'read')
  listConversations(
    @CurrentUser() user: UserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('type') type?: string,
  ) {
    const conversationType =
      type === ConversationType.GROUP || type === ConversationType.DIRECT ? type : undefined;
    return this.chatService.listConversations(user.id, getPaginationParams(page, limit), {
      search,
      type: conversationType,
    });
  }

  @Get('conversations/direct/:targetUserId')
  @RequirePermission('chat', 'read')
  findDirectConversation(
    @CurrentUser() user: UserPayload,
    @Param('targetUserId', new ParseUUIDPipe({ version: '4' })) targetUserId: string,
  ) {
    return this.chatService.findDirectConversation(user.id, targetUserId);
  }

  @Get('conversations/:conversationId')
  @RequirePermission('chat', 'read')
  getConversation(
    @CurrentUser() user: UserPayload,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' })) conversationId: string,
  ) {
    return this.chatService.getConversation(user.id, conversationId);
  }

  @Get('users')
  @RequirePermission('chat', 'read')
  searchUsers(
    @CurrentUser() user: UserPayload,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.chatService.searchUsers(user.id, search, getPaginationParams(page, limit));
  }

  @Post('conversations/direct')
  @RequirePermission('chat', 'send')
  async createDirectConversation(
    @CurrentUser() user: UserPayload,
    @Body() dto: CreateDirectConversationDto,
  ) {
    const { created, conversation } = await this.chatService.createDirectConversation(
      user.id,
      dto.targetUserId,
    );
    // Chỉ publish realtime khi thực sự tạo cuộc hội thoại mới.
    // Nếu cuộc hội thoại giữa 2 người đã tồn tại thì không gửi toast conversation:new cho người kia.
    if (created) {
      await this.chatGateway.publishConversationNew(conversation, [dto.targetUserId]);
    }
    return conversation;
  }

  @Post('conversations/groups')
  @RequirePermission('chat', 'manage_groups')
  async createGroupConversation(
    @CurrentUser() user: UserPayload,
    @Body() dto: CreateGroupConversationDto,
  ) {
    const conversation = await this.chatService.createGroupConversation(user.id, dto);
    const recipientIds = [...new Set((dto.memberIds ?? []).filter((id) => id !== user.id))];
    if (recipientIds.length > 0) {
      await this.chatGateway.publishConversationNew(conversation, recipientIds);
    }
    return conversation;
  }

  @Patch('conversations/:conversationId')
  @RequirePermission('chat', 'manage_groups')
  async updateGroupConversation(
    @CurrentUser() user: UserPayload,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' })) conversationId: string,
    @Body() dto: UpdateGroupConversationDto,
  ) {
    const conversation = await this.chatService.updateGroupConversation(
      user.id,
      conversationId,
      dto.title,
    );
    await this.chatGateway.publishConversationUpdated(
      conversationId,
      conversation.members.map(({ userId }) => userId),
    );
    return conversation;
  }

  @Post('conversations/:conversationId/members')
  @RequirePermission('chat', 'manage_groups')
  async addMembers(
    @CurrentUser() user: UserPayload,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' })) conversationId: string,
    @Body() dto: AddConversationMembersDto,
  ) {
    const { conversation, addedMemberIds, existingMemberIds } = await this.chatService.addMembers(
      user.id,
      conversationId,
      dto.memberIds,
    );
    if (addedMemberIds.length) {
      await this.chatGateway.publishConversationNew(
        { ...conversation, unreadCount: 0 },
        addedMemberIds,
      );
    }
    if (existingMemberIds.length) {
      await this.chatGateway.publishConversationUpdated(conversationId, existingMemberIds);
    }
    return conversation;
  }

  @Delete('conversations/:conversationId/members/:memberId')
  @RequirePermission('chat', 'manage_groups')
  async removeMember(
    @CurrentUser() user: UserPayload,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' })) conversationId: string,
    @Param('memberId', new ParseUUIDPipe({ version: '4' })) memberId: string,
  ) {
    const { remainingMemberIds, ...result } = await this.chatService.removeMember(
      user.id,
      conversationId,
      memberId,
    );
    await this.chatGateway.removeUserFromConversation(conversationId, memberId);
    if (remainingMemberIds.length) {
      await this.chatGateway.publishConversationUpdated(conversationId, remainingMemberIds);
    }
    return result;
  }

  @Delete('conversations/:conversationId')
  @RequirePermission('chat', 'manage_groups')
  async deleteGroupConversation(
    @CurrentUser() user: UserPayload,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' })) conversationId: string,
  ) {
    const { memberIds, ...result } = await this.chatService.deleteGroupConversation(
      user.id,
      conversationId,
    );
    await this.chatGateway.publishConversationDeleted(conversationId, memberIds);
    return result;
  }

  @Get('conversations/:conversationId/messages')
  @RequirePermission('chat', 'read')
  listMessages(
    @CurrentUser() user: UserPayload,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' })) conversationId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.chatService.listMessages(user.id, conversationId, getPaginationParams(page, limit));
  }

  @Post('conversations/:conversationId/messages')
  @RequirePermission('chat', 'send')
  async sendMessage(
    @CurrentUser() user: UserPayload,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' })) conversationId: string,
    @Body() dto: SendChatMessageDto,
  ) {
    const { message, memberUnreadCounts } = await this.chatService.sendMessage(
      user.id,
      conversationId,
      dto.content,
    );
    await this.chatGateway.dispatchMessageSent(
      user.id,
      conversationId,
      message,
      memberUnreadCounts,
    );
    return message;
  }

  @Post('conversations/:conversationId/read')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('chat', 'read')
  async markConversationRead(
    @CurrentUser() user: UserPayload,
    @Param('conversationId', new ParseUUIDPipe({ version: '4' })) conversationId: string,
  ) {
    const result = await this.chatService.markConversationRead(user.id, conversationId);
    if (result.reset) {
      this.chatGateway.notifyUser(user.id, 'conversation:read', {
        conversationId,
        unreadCount: 0,
      });
    }
    return result;
  }

  @Get('unread-summary')
  @RequirePermission('chat', 'read')
  async getUnreadSummary(@CurrentUser() user: UserPayload) {
    return this.chatService.getUnreadSummary(user.id);
  }
}
