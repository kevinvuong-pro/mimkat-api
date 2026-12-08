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
} from '@nestjs/common';

import { ChatGateway } from '@/chat/chat.gateway';
import { ChatService } from '@/chat/chat.service';
import { RbacGuard } from '@/common/guards/rbac.guard';
import { ConversationType } from '@/generated/prisma/client';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { SendChatMessageDto } from '@/chat/dto/send-chat-message.dto';
import { ChatEvents, ChatMessageSentEvent } from '@/common/events/chat-events';
import { AddConversationMembersDto } from '@/chat/dto/add-conversation-members.dto';
import { CreateGroupConversationDto } from '@/chat/dto/create-group-conversation.dto';
import { UpdateGroupConversationDto } from '@/chat/dto/update-group-conversation.dto';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';
import { CreateDirectConversationDto } from '@/chat/dto/create-direct-conversation.dto';

@Controller('chat')
@UseGuards(RbacGuard)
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
    return this.chatService.listConversations(
      user.id,
      getPaginationParams(Number(page), Number(limit)),
      { search, type: conversationType },
    );
  }

  @Get('users')
  @RequirePermission('chat', 'read')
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
  @RequirePermission('chat', 'call')
  getIceServers() {
    return this.chatService.getIceServers();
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
    @Param('conversationId') conversationId: string,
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
    @Param('conversationId') conversationId: string,
    @Body() dto: AddConversationMembersDto,
  ) {
    const { conversation, addedMemberIds, existingMemberIds } = await this.chatService.addMembers(
      user.id,
      conversationId,
      dto.memberIds,
    );
    if (addedMemberIds.length) {
      await this.chatGateway.publishConversationNew(conversation, addedMemberIds);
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
    @Param('conversationId') conversationId: string,
    @Param('memberId') memberId: string,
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
    @Param('conversationId') conversationId: string,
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
  @RequirePermission('chat', 'send')
  async sendMessage(
    @CurrentUser() user: UserPayload,
    @Param('conversationId') conversationId: string,
    @Body() dto: SendChatMessageDto,
  ) {
    const { message, memberUnreadCounts } = await this.chatService.sendMessage(
      user.id,
      conversationId,
      dto.content,
    );
    await this.chatGateway.publishMessageNew(message, memberUnreadCounts);
    ChatEvents.emit(ChatMessageSentEvent, {
      conversationId,
      senderId: user.id,
      messageId: message.id,
      createdAt: message.createdAt,
      memberIds: memberUnreadCounts.map(({ userId }) => userId),
    });
    return message;
  }

  @Post('conversations/:conversationId/read')
  @RequirePermission('chat', 'read')
  async markConversationRead(
    @CurrentUser() user: UserPayload,
    @Param('conversationId') conversationId: string,
  ) {
    return this.chatService.markConversationRead(user.id, conversationId);
  }

  @Get('unread-summary')
  @RequirePermission('chat', 'read')
  async getUnreadSummary(@CurrentUser() user: UserPayload) {
    return this.chatService.getUnreadSummary(user.id);
  }
}
