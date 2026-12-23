# Realtime chat

Chat messages are persisted in PostgreSQL and delivered to connected clients
through the Socket.IO `/chat` namespace. When a message is sent via either REST
(`POST /chat/conversations/:id/messages`) or Socket.IO (`message:send`), the API
emits `ChatMessageSentEvent`. `NotificationsService.handleChatMessageSent`
filters for offline, active recipients who have `chat/read` permission and
non-revoked FCM tokens tied to live, non-expired sessions, sends the FCM push
notification, and revokes any invalid FCM tokens returned by Firebase. Chat
activity does not create notification inbox rows.

## Database and migration

The chat schema adds `Conversation`, `ConversationMember`, and `ChatMessage`.
Direct conversations have a unique canonical `privateKey`, preventing duplicate
1-to-1 threads. Group removal and conversation deletion cascade their messages.

Apply the migration and regenerate Prisma Client:

```bash
cd gia-pha-api
npx prisma migrate deploy
npx prisma generate
```

## Access rules

- Every REST and Socket.IO connection requires a valid access JWT and an active
  database session. Incoming socket packets are validated against a 10-second
  per-session active cache (`SESSION_CACHE_TTL_MS = 10_000`, invalidated
  immediately on `SessionRevokedEvent`) alongside full DB re-validation on
  handshake and every 30 seconds, plus per-socket rate limiting (60 packets per
  10-second window).
- Access is controlled via RBAC (`RbacGuard` / `@RequirePermission`):
  - `chat/read`: list conversations and messages, look up an existing direct
    conversation, search active users, mark conversations read, get unread
    summary, join/leave rooms, and receive `message:new` / `conversation:new` /
    `conversation:updated` events.
  - `chat/send`: create direct conversations and send messages (REST and
    Socket.IO).
  - `chat/manage_groups`: create, rename, add/remove members from, or delete
    group conversations (checked by `RbacGuard` and `ChatService`). Modifying an
    existing group also requires group membership (`requireManagedGroup` /
    `assertMemberInGroup`), and
    `removeMember` rejects self-removal, removing the group creator (`createdById`), or removing the last remaining member (`400`/`403`); `deleteGroupConversation` is restricted to the group creator or system admin (`*/*`); and `addMembers` enforces a 101-member group cap.
- Socket.IO `/chat` handshake requires at least one of `chat/read`, `chat/send`,
  or `notifications/read`.
- Users can access only conversations they belong to.
- Message content is limited to 4,000 characters.

## HTTP API

All responses use the standard API envelope. Collection endpoints use
`page`/`limit` (default `page=1`, `limit=10`, capped at `100`) and return `{ items, meta }`.

| Method | Path                                                                | Permission           | Purpose                                                                                    |
| ------ | ------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------ |
| GET    | `/chat/conversations?page=1&limit=10&search=...&type=DIRECT\|GROUP` | `chat/read`          | List the caller's conversations (optional `search` and `type` filters, with `unreadCount`) |
| GET    | `/chat/conversations/direct/:targetUserId`                          | `chat/read`          | Look up an existing direct conversation with a user without creating one                   |
| GET    | `/chat/conversations/:id`                                           | `chat/read`          | Fetch a single conversation (with `unreadCount`) for deep-linked threads                   |
| GET    | `/chat/users?search=...&page=1&limit=10`                            | `chat/read`          | Search active users for direct/group chats                                                 |
| GET    | `/chat/conversations/:id/messages?page=1&limit=10`                  | `chat/read`          | List newest messages first                                                                 |
| POST   | `/chat/conversations/:id/read`                                      | `chat/read`          | Mark conversation as read (reset `unreadCount` to `0`)                                     |
| GET    | `/chat/unread-summary`                                              | `chat/read`          | Return unread conversation count and per-thread counts                                     |
| POST   | `/chat/conversations/direct`                                        | `chat/send`          | Create or return a direct conversation (`targetUserId`)                                    |
| POST   | `/chat/conversations/groups`                                        | `chat/manage_groups` | Create a group (`title`, optional `memberIds`)                                             |
| PATCH  | `/chat/conversations/:id`                                           | `chat/manage_groups` | Change a group's `title`                                                                   |
| POST   | `/chat/conversations/:id/members`                                   | `chat/manage_groups` | Add `memberIds` to a group                                                                 |
| DELETE | `/chat/conversations/:id/members/:userId`                           | `chat/manage_groups` | Remove a member from a group (blocks self-removal and removing the last member)            |
| DELETE | `/chat/conversations/:id`                                           | `chat/manage_groups` | Delete a group and its messages                                                            |
| POST   | `/chat/conversations/:id/messages`                                  | `chat/send`          | Persist, broadcast, and emit `ChatMessageSentEvent` (`content`)                            |

Messages are returned newest-first by the API. Clients fetch subsequent pages
when the message viewport is scrolled to its top and reverse the pages for
chronological display.

## Socket.IO

Connect to `${NEXT_PUBLIC_API_URL}/chat` with the access token in the Socket.IO
`auth.token` field. WebSocket transport is preferred, with HTTP long-polling
fallback for networks that do not support WebSockets. The gateway validates the
user session per event (using a 10s cache invalidated immediately on session
revocation), enforces per-socket rate limiting (`60` packets / `10s`, rejecting
excess packets with `Too many requests`), and scopes all rooms to authorized
conversation membership.

| Client event         | Payload                       | Server event                  |
| -------------------- | ----------------------------- | ----------------------------- |
| `conversation:join`  | `{ conversationId }`          | `conversation:joined`         |
| `conversation:leave` | `{ conversationId }`          | `conversation:left`           |
| `message:send`       | `{ conversationId, content }` | `message:new`, `message:sent` |

Additional server-pushed events on `/chat`:

- `message:new`: `{ conversationId, message, unreadCount }` (pushed to `user:<id>` rooms of members with `chat/read`)
- `conversation:new`: conversation object (pushed when a direct/group conversation is created or members are added)
- `conversation:updated`: `{ conversationId }` (pushed when a group conversation is updated, e.g., renamed or membership changes)
- `conversation:read`: `{ conversationId, unreadCount: 0 }` (pushed to the caller's `user:<id>` room for multi-tab unread sync)
- `conversation:removed`: `{ conversationId }` (pushed when a user is removed from a group)
- `conversation:deleted`: `{ conversationId }` (pushed when a group conversation is deleted)
- `notification:new`: inbox notification payload (pushed to users with `notifications/read`)

## Web apps and PWA

Both `gia-pha-client` and `gia-pha-admin` use `NEXT_PUBLIC_API_URL` for HTTP and
Socket.IO. The apps reconnect automatically and fall back to polling, and their
_Find conversations_ dialog searches both people and group chats. Selecting a
person calls `GET /chat/conversations/direct/:targetUserId` to open an existing
thread if one exists, and defers `POST /chat/conversations/direct` until the
first message is actually sent. Their service
workers are unchanged: chat events use a dedicated Socket.IO namespace and do
not alter FCM push subscriptions or notification handling.

## Tests

Run the API unit tests with:

```bash
cd gia-pha-api
npm test -- --runInBand
```

The chat unit tests cover group-manager enforcement, group membership
initialization, self-chat rejection, and message membership authorization.
