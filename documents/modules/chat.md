# Realtime chat

Chat is implemented independently of the FCM notification module. Chat messages
are persisted in PostgreSQL and delivered to connected clients through the
Socket.IO `/chat` namespace. Chat activity does not create inbox notifications
or trigger FCM pushes.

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
  database session. Session status and JWT expiry are checked on incoming socket
  packets.
- Users can create direct conversations, search active users, and access only
  conversations they belong to.
- Only accounts with the exact `admin` or `system-admin` role can create,
  rename, add/remove members from, or delete group conversations. These checks
  are enforced by the API, not only the UI.
- Video signaling is permitted only to members of a direct conversation.
- Message content is limited to 4,000 characters.

## HTTP API

All responses use the standard API envelope. Collection endpoints use
`page`/`limit` and return `{ items, meta }`; `limit` is capped at 100.

| Method | Path                                               | Purpose                                                 |
| ------ | -------------------------------------------------- | ------------------------------------------------------- |
| GET    | `/chat/conversations?page=1&limit=20`              | List the caller's conversations                         |
| GET    | `/chat/users?search=...&page=1&limit=20`           | Search active users for direct/group chats              |
| GET    | `/chat/conversations/:id/messages?page=1&limit=20` | List newest messages first                              |
| POST   | `/chat/conversations/direct`                       | Create or return a direct conversation (`targetUserId`) |
| POST   | `/chat/conversations/groups`                       | Admin creates a group (`title`, optional `memberIds`)   |
| PATCH  | `/chat/conversations/:id`                          | Admin changes a group's `title`                         |
| POST   | `/chat/conversations/:id/members`                  | Admin adds `memberIds`                                  |
| DELETE | `/chat/conversations/:id/members/:userId`          | Admin removes a member                                  |
| DELETE | `/chat/conversations/:id`                          | Admin deletes a group and its messages                  |
| POST   | `/chat/conversations/:id/messages`                 | Persist and broadcast a message (`content`)             |
| PATCH  | `/chat/conversations/:id/read`                     | Update the caller's read timestamp                      |
| GET    | `/chat/ice-servers`                                | Return WebRTC ICE configuration                         |

Messages are returned newest-first by the API. Clients fetch subsequent pages
when the message viewport is scrolled to its top and reverse the pages for
chronological display.

## Socket.IO

Connect to `${NEXT_PUBLIC_API_URL}/chat` with the access token in the Socket.IO
`auth.token` field. WebSocket transport is preferred, with HTTP long-polling
fallback for networks that do not support WebSockets. The gateway revalidates
the user session per event and scopes all rooms to authorized conversation
membership.

| Client event         | Payload                                               | Server event                  |
| -------------------- | ----------------------------------------------------- | ----------------------------- |
| `conversation:join`  | `{ conversationId }`                                  | `conversation:joined`         |
| `conversation:leave` | `{ conversationId }`                                  | `conversation:left`           |
| `message:send`       | `{ conversationId, content }`                         | `message:new`, `message:sent` |
| `call:signal`        | `{ conversationId, kind, description? / candidate? }` | `call:signal`                 |

`call:signal.kind` is `offer`, `answer`, `ice-candidate`, or `end`. Signaling is
relayed only to the other member of the direct conversation. Audio/video itself
is peer-to-peer through WebRTC and is never sent through the API.

## Video connectivity

The API always returns a public STUN server. For reliable calls across NATs and
restrictive networks, configure a TURN service on the API:

```dotenv
TURN_SERVER_URLS="turn:turn.example.com:3478,turns:turn.example.com:5349"
TURN_USERNAME="short-lived-turn-username"
TURN_CREDENTIAL="short-lived-turn-credential"
```

Use TURN credentials with an appropriately short lifetime in production.
Browsers require HTTPS (except localhost) for camera and microphone access.
Incoming calls are signaled only while both participants are online and have
the direct conversation open.

## Web apps and PWA

Both `mimkat-client` and `mimkat-admin` use `NEXT_PUBLIC_API_URL` for HTTP and
Socket.IO. The apps reconnect automatically and fall back to polling. Their
service workers are unchanged: chat events use a dedicated Socket.IO namespace
and do not alter FCM push subscriptions or notification handling.

## Tests

Run the API unit tests with:

```bash
cd mimkat-api
npm test -- --runInBand
```

The chat unit tests cover group-manager enforcement, group membership
initialization, self-chat rejection, message membership authorization, and
direct-call signaling access/relay behavior.
