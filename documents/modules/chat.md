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
cd mimkat-api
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
  - `chat/read`: list conversations and messages, search active users, mark
    conversations read, get unread summary, join/leave rooms, and receive
    `message:new` / `conversation:new` / `conversation:updated` events.
  - `chat/send`: create direct conversations and send messages (REST and
    Socket.IO).
  - `chat/call`: fetch ICE servers and relay WebRTC `call:signal` events (both
    caller and peer must have `chat/call`).
  - `chat/manage_groups`: create, rename, add/remove members from, or delete
    group conversations (checked by `RbacGuard` and `ChatService`). Modifying an
    existing group also requires group membership (`requireManagedGroup` /
    `assertMemberInGroup`), and
    `removeMember` rejects self-removal, removing the group creator (`createdById`), or removing the last remaining member (`400`/`403`); `deleteGroupConversation` is restricted to the group creator or system admin (`*/*`); and `addMembers` enforces a 101-member group cap.
- Socket.IO `/chat` handshake requires at least one of `chat/read`, `chat/send`,
  `chat/call`, or `notifications/read`.
- Users can access only conversations they belong to.
- Video signaling is permitted only to members of a direct conversation.
- Message content is limited to 4,000 characters.

## HTTP API

All responses use the standard API envelope. Collection endpoints use
`page`/`limit` (default `page=1`, `limit=10`, capped at `100`) and return `{ items, meta }`.

| Method | Path                                                                | Permission           | Purpose                                                                                    |
| ------ | ------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------ |
| GET    | `/chat/conversations?page=1&limit=10&search=...&type=DIRECT\|GROUP` | `chat/read`          | List the caller's conversations (optional `search` and `type` filters, with `unreadCount`) |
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
| GET    | `/chat/ice-servers`                                                 | `chat/call`          | Return WebRTC ICE configuration                                                            |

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

| Client event         | Payload                                               | Server event                      |
| -------------------- | ----------------------------------------------------- | --------------------------------- |
| `conversation:join`  | `{ conversationId }`                                  | `conversation:joined`             |
| `conversation:leave` | `{ conversationId }`                                  | `conversation:left`               |
| `message:send`       | `{ conversationId, content }`                         | `message:new`, `message:sent`     |
| `call:signal`        | `{ conversationId, kind, description? / candidate? }` | `call:signal`, `call:signal:sent` |
| `call:sync-pending`  | _(empty / omitted)_                                   | `call:pending:synced`             |

Additional server-pushed events on `/chat`:

- `message:new`: `{ conversationId, message, unreadCount }` (pushed to `user:<id>` rooms of members with `chat/read`)
- `conversation:new`: conversation object (pushed when a direct/group conversation is created or members are added)
- `conversation:updated`: `{ conversationId }` (pushed when a group conversation is updated, e.g., renamed or membership changes)
- `conversation:read`: `{ conversationId, unreadCount: 0 }` (pushed to the caller's `user:<id>` room for multi-tab unread sync)
- `conversation:removed`: `{ conversationId }` (pushed when a user is removed from a group)
- `conversation:deleted`: `{ conversationId }` (pushed when a group conversation is deleted)
- `notification:new`: inbox notification payload (pushed to users with `notifications/read`)

`call:signal.kind` is `offer`, `answer`, `ice-candidate`, or `end`. Signaling is
relayed only to the other member of the direct conversation. Audio/video itself
is peer-to-peer through WebRTC and is never sent through the API.

## Video connectivity

The API always returns a public STUN server. For reliable calls across NATs and
restrictive networks, configure a TURN service on the API:

```dotenv
TURN_SERVER_URLS="turn:turn.example.com:3478,turns:turn.example.com:5349"
TURN_SHARED_SECRET="shared-hmac-secret-matching-coturn"
# Or static credentials when TURN_SHARED_SECRET is unset:
TURN_USERNAME="short-lived-turn-username"
TURN_CREDENTIAL="short-lived-turn-credential"
```

Use TURN credentials with an appropriately short lifetime in production.
Browsers require HTTPS (except localhost) for camera and microphone access.
`call:signal` is emitted to both `conversation:<id>` and `user:<peerId>`, so an
online peer receives incoming calls even without having the conversation open.
When an `offer` is sent, the gateway also buffers the pending call in memory for
60 seconds (up to 50 ICE candidates) and emits `ChatCallOfferEvent` so
`NotificationsService` sends a high-priority FCM push (`type: "chat_call"`) to
wake an offline peer. Once the peer opens the app and emits `call:sync-pending`,
the gateway replays the buffered `offer` and ICE candidates and responds with
`call:pending:synced`.

## Web apps and PWA

Both `mimkat-client` and `mimkat-admin` use `NEXT_PUBLIC_API_URL` for HTTP and
Socket.IO. The apps reconnect automatically and fall back to polling, and their
_Find conversations_ dialog searches both people and group chats. Their service
workers are unchanged: chat events use a dedicated Socket.IO namespace and do
not alter FCM push subscriptions or notification handling.

## Tests

Run the API unit tests with:

```bash
cd mimkat-api
npm test -- --runInBand
```

The chat unit tests cover group-manager enforcement, group membership
initialization, self-chat rejection, message membership authorization, and
direct-call signaling access/relay behavior.
