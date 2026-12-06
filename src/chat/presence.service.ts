import { Injectable } from '@nestjs/common';

/**
 * Tracks which users currently have an active chat websocket connection.
 * Used to decide whether a chat message recipient needs a push notification.
 */
@Injectable()
export class PresenceService {
  private readonly onlineCounts = new Map<string, number>();

  add(userId: string) {
    this.onlineCounts.set(userId, (this.onlineCounts.get(userId) ?? 0) + 1);
  }

  remove(userId: string) {
    const count = this.onlineCounts.get(userId);
    if (!count) return;
    if (count <= 1) {
      this.onlineCounts.delete(userId);
    } else {
      this.onlineCounts.set(userId, count - 1);
    }
  }

  isOnline(userId: string) {
    return (this.onlineCounts.get(userId) ?? 0) > 0;
  }

  getOnlineUsers() {
    return new Set(this.onlineCounts.keys());
  }
}
