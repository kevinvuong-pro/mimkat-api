# Push notifications (FCM)

Mimkat stores notification inbox entries, browser registration tokens, and per-device delivery attempts in PostgreSQL. Firebase Cloud Messaging (FCM) delivers web push to both the regular web app and its installed PWA. The client asks for browser permission only after the user selects **Enable push**; once granted, a global `PushTokenSync` runs on login to silently register or sync the existing browser FCM token (unless the user has opted out). When a new inbox notification is created, the API also emits `notification:new` on the Socket.IO `/chat` namespace for real-time badge updates. In addition, incoming chat messages (`ChatMessageSentEvent`, emitted by both REST and Socket.IO message sends) trigger FCM pushes to offline, active recipients with `chat/read` permission and live sessions—revoking invalid tokens on failure—without creating inbox entries, and incoming direct calls (`ChatCallOfferEvent`) trigger high-priority FCM pushes (`type: "chat_call"`, 60s TTL) to peers with `chat/call` permission.

## Setup

1. Enable Firebase Cloud Messaging in the Firebase project and register a Web App.
2. In Firebase Console, create a Web Push certificate key pair and use its public VAPID key in both web applications.
3. Configure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` on the API from the downloaded service-account JSON. Keep all three values private and do not add them to source control.
4. Configure the six `NEXT_PUBLIC_FIREBASE_*` values in both `mimkat-client` and `mimkat-admin` from the Firebase Web App configuration and VAPID key. These web-app settings are public; the service-account credential is not.
5. Apply the migration and regenerate Prisma Client:

   ```bash
   cd mimkat-api
   npx prisma migrate deploy
   npx prisma generate
   ```

6. Serve the web apps over HTTPS (localhost is permitted for development). Each app registers its root-scoped `/sw.js`; the worker forwards foreground messages (including `url`) only to a single focused/visible window client (preferring the focused tab), displays background notifications, and opens only same-origin destinations.

See each repository's `.env.example` for the expected variable names. Push is disabled in a web app until its Firebase configuration is present. The API can still store inbox notifications when FCM credentials are unavailable; queued device deliveries wait for credentials and are retried.

## RBAC permissions

| Permission                     | Granted by migration | Purpose                                              |
| ------------------------------ | -------------------- | ---------------------------------------------------- |
| `notifications/read`           | `user`, `admin`      | List and mark the caller's own inbox entries as read |
| `notifications/manage_devices` | `user`, `admin`      | Register or revoke the caller's own browser token    |
| `notifications/create`         | `admin`              | Send a notification to active users                  |

`system-admin` receives these through `*/*`. All user-facing endpoints also scope database operations to the authenticated user; RBAC never grants access to another user's inbox or tokens.

## API

All endpoints require an authenticated session and use the standard success response envelope.

| Method   | Path                                  | Permission                     | Purpose                                                                                                                                                                                       |
| -------- | ------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/notifications/devices`              | `notifications/manage_devices` | Upsert the caller's FCM token                                                                                                                                                                 |
| `DELETE` | `/notifications/devices`              | `notifications/manage_devices` | Revoke the caller's token                                                                                                                                                                     |
| `GET`    | `/notifications?page=1&limit=10`      | `notifications/read`           | Return the caller's paginated inbox                                                                                                                                                           |
| `GET`    | `/notifications/unread-count`         | `notifications/read`           | Return `{ unreadCount }` for the caller's unread inbox notifications                                                                                                                          |
| `PATCH`  | `/notifications/:notificationId/read` | `notifications/read`           | Mark an owned notification as read                                                                                                                                                            |
| `POST`   | `/admin/notifications`                | `notifications/create`         | Send to up to 500 selected active users (`userIds`) with `notifications/read`, or broadcast to all other active users with `notifications/read` (excluding the caller) when `sendToAll: true` |

Example request to register a browser:

```json
{
  "token": "firebase-registration-token",
  "platform": "WEB",
  "deviceType": "web",
  "deviceName": "Browser name",
  "userAgent": "Browser user-agent"
}
```

Example send request:

```json
{
  "userIds": ["recipient-user-uuid"],
  "sendToAll": false,
  "type": "announcement",
  "title": "Service update",
  "body": "The service will be unavailable briefly.",
  "url": "/home",
  "metadata": {}
}
```

When `sendToAll` is `false` or omitted, `userIds` is required and must contain `1..500` UUIDv4 values. When `sendToAll` is `true`, `userIds` is ignored and `createForUsers` broadcasts to every other active user with `notifications/read` permission (excluding the caller). In both modes, inbox entries are saved for all eligible recipients even if they have no active device, and FCM deliveries are queued for recipients with non-revoked tokens bound to live sessions. `title`, `type`, and `body` are required; `url` and `metadata` are optional. `url`, when present, must match `^\/(?![\\/])` (a same-origin path beginning with a single `/`, rejecting both `//` and `/\`) and is limited to 256 characters. FCM previews are limited to 500 characters; the inbox retains the full message. FCM tokens are bound to their registering session, so logging out or deleting that session removes the token and its pending deliveries. Invalid registration tokens are revoked, and transient delivery errors retry with exponential delay up to five attempts—re-checking `notifications/read`, `isActive`, and a live session before retrying. A scheduled worker reclaims deliveries left in `PROCESSING` by an interrupted worker.

The admin app's **Notifications** page requires `notifications/read` to view its inbox and `notifications/create` (plus `users/read` for recipient selection) to compose a message. The client app's **Notifications** page provides the inbox and browser opt-in controls.
