import { EventEmitter } from 'events';

/**
 * Shared bus for session revocation events so Auth/Users/Verification modules
 * can immediately disconnect active WebSocket clients without circular module
 * dependencies.
 */
export const SessionEvents = new EventEmitter();

export const SessionRevokedEvent = 'session.revoked';

export interface SessionRevokedPayload {
  userId?: string;
  sessionIds?: string[];
}
