import { EventEmitter } from 'events';

/**
 * Shared bus between chat module and notification module so that chat-related
 * side effects (push notification to offline members, etc.) can be handled
 * without creating a circular module dependency.
 */
export const ChatEvents = new EventEmitter();

export const ChatMessageSentEvent = 'chat.message.sent';
export const ChatCallOfferEvent = 'chat.call.offer';

export interface ChatMessageSentPayload {
  createdAt: Date;
  senderId: string;
  messageId: string;
  memberIds: string[];
  conversationId: string;
}

export interface ChatCallOfferPayload {
  peerId: string;
  createdAt: Date;
  callerId: string;
  callerName: string;
  conversationId: string;
}
