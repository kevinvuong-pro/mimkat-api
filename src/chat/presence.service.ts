import { Injectable } from '@nestjs/common';

/**
 * Tracks which users currently have an active chat websocket connection.
 * Used to decide whether a chat message recipient needs a push notification.
 */
@Injectable()
export class PresenceService {
  private readonly onlineUsers = new Set<string>();

  add(userId: string) {
    this.onlineUsers.add(userId);
  }

  remove(userId: string) {
    this.onlineUsers.delete(userId);
  }

  isOnline(userId: string) {
    return this.onlineUsers.has(userId);
  }

  getOnlineUsers() {
    return this.onlineUsers;
  }
}
