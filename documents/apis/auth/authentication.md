# Authentication API Documentation

## Overview

API xác thực người dùng sử dụng Bearer tokens.

**Base URL**: `/auth`

**Authentication Method**:

- Frontend và mobile/API clients lưu token ở phía client và gửi qua `Authorization: Bearer {accessToken}`.

**Security Features**:

- Bcrypt password hashing (12 rounds)
- JWT tokens (HS256)
- Session management với device tracking
- Rate limiting
- Token rotation khi refresh
- Maximum 12 concurrent sessions per user
- Session bị giới hạn tuyệt đối trong 30 ngày kể từ lúc tạo

---

## Endpoints

### 1. Register (Đăng ký)

Tạo tài khoản người dùng mới với email và mật khẩu. Khi `ENABLE_SIGNUP_EMAIL_VERIFICATION=true` (mặc định), hệ thống gửi email xác thực và người dùng phải xác thực trước khi đăng nhập. Khi đặt biến này thành `false`, tài khoản được đánh dấu đã xác thực ngay và không gửi email xác thực.

**Endpoint**: `POST /auth/register`

**Rate Limit**: 5 requests / 15 phút (900 seconds)

**Authentication**: Không yêu cầu (Public)

#### Request Body

```json
{
  "email": "user@example.com",
  "password": "SecurePass123"
}
```

| Field    | Type   | Required | Validation                                             | Description          |
| -------- | ------ | -------- | ------------------------------------------------------ | -------------------- |
| email    | string | Yes      | Valid email format                                     | Email của người dùng |
| password | string | Yes      | 8–72 characters, ≥1 uppercase, ≥1 lowercase, ≥1 number | Mật khẩu             |

**Password Requirements:**

- Tối thiểu 8 ký tự, tối đa 72 ký tự
- Phải chứa ít nhất 1 chữ hoa (`A-Z`), 1 chữ thường (`a-z`) và 1 chữ số (`0-9`) (đồng bộ với `ChangePasswordDto` và `ResetPasswordDto`)

#### Response

**Success (201 Created)**

```json
{
  "success": true,
  "statusCode": 201,
  "message": "Resource created successfully",
  "data": null,
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/register"
}
```

**Error Responses**

- **400 Bad Request**: Dữ liệu không hợp lệ

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation failed",
  "error": "Bad Request",
  "errors": [
    {
      "field": "email",
      "constraint": "isEmail",
      "message": "Invalid email format"
    },
    {
      "field": "password",
      "constraint": "minLength",
      "message": "Password must be at least 8 characters long"
    }
  ],
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/register"
}
```

- **409 Conflict**: Email đã tồn tại

```json
{
  "success": false,
  "statusCode": 409,
  "message": "Email already in use",
  "error": "Conflict",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/register"
}
```

- **429 Too Many Requests**: Vượt quá rate limit

```json
{
  "success": false,
  "statusCode": 429,
  "message": "Too many requests",
  "error": "Too Many Requests",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/register"
}
```

#### cURL Example

```bash
curl -X POST http://localhost:3000/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "email": "user@example.com",
    "password": "SecurePass123"
  }'
```

#### Notes

- Mật khẩu được hash bằng bcrypt với salt rounds = 12
- Khi `ENABLE_SIGNUP_EMAIL_VERIFICATION=true`, token xác thực email có hiệu lực 48 giờ
- Khi yêu cầu xác thực được bật, email xác thực được gửi sau khi đăng ký (nếu enqueue thất bại, user vẫn được tạo)
- Người dùng phải xác thực email trước khi đăng nhập nếu `ENABLE_SIGNUP_EMAIL_VERIFICATION=true`
- Token xác thực được lưu dưới dạng SHA-256 digest (`verificationTokenDigest`) trong database để tra cứu an toàn

---

### 2. Login (Đăng nhập)

Đăng nhập vào hệ thống với email và password. API trả về cặp token trong response body.

**Endpoint**: `POST /auth/login`

**Rate Limit**: 10 requests / 15 phút (900 seconds)

**Authentication**: Không yêu cầu (Public)

#### Request Body

```json
{
  "email": "user@example.com",
  "password": "SecurePass123"
}
```

| Field    | Type   | Required | Description      |
| -------- | ------ | -------- | ---------------- |
| email    | string | Yes      | Email đã đăng ký |
| password | string | Yes      | Mật khẩu         |

#### Response

**Success (200 OK)**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Operation completed successfully",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  },
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/login"
}
```

**Lưu token**: Frontend lưu `accessToken` và `refreshToken` trong `localStorage`.

| Field        | Type   | Description                                                           |
| ------------ | ------ | --------------------------------------------------------------------- |
| accessToken  | string | JWT token để xác thực các API requests (1 giờ)                        |
| refreshToken | string | Token để làm mới accessToken trong 7 ngày, với session tối đa 30 ngày |

**Error Responses**

- **400 Bad Request**: Dữ liệu không hợp lệ

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation failed",
  "error": "Bad Request",
  "errors": [
    {
      "field": "email",
      "constraint": "isEmail",
      "message": "Invalid email format"
    },
    {
      "field": "password",
      "constraint": "isNotEmpty",
      "message": "Password is required"
    }
  ],
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/login"
}
```

- **401 Unauthorized**: Sai email hoặc mật khẩu (bao gồm cả trường hợp user không tồn tại hoặc tài khoản chưa đặt mật khẩu — `login()` chạy `bcrypt.compare()` với dummy hash để tránh account enumeration)

```json
{
  "success": false,
  "statusCode": 401,
  "message": "Invalid email or password",
  "error": "Unauthorized",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/login"
}
```

- **401 Unauthorized**: Email chưa được xác thực

```json
{
  "success": false,
  "statusCode": 401,
  "message": "Please verify your email address before logging in. Check your inbox for the verification link.",
  "error": "Unauthorized",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/login"
}
```

- **401 Unauthorized**: Tài khoản bị vô hiệu hóa

```json
{
  "success": false,
  "statusCode": 401,
  "message": "Account has been disabled",
  "error": "Unauthorized",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/login"
}
```

- **429 Too Many Requests**: Vượt quá rate limit

```json
{
  "success": false,
  "statusCode": 429,
  "message": "Too many requests",
  "error": "Too Many Requests",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/login"
}
```

#### cURL Examples

**With response tokens:**

```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "user@example.com",
    "password": "SecurePass123"
  }'
```

#### Notes

- **Authentication**: Gửi `Authorization: Bearer {accessToken}` cho các endpoint cần đăng nhập.
- **Refresh**: Gửi `refreshToken` trong request body tới `POST /auth/refresh`.
- Hệ thống tự động thu thập thông tin thiết bị từ request headers
- Mỗi người dùng có giới hạn **12 phiên đăng nhập đồng thời** (MAX_CONCURRENT_SESSIONS)
- Khi vượt quá giới hạn, phiên cũ nhất (theo lastUsedAt) sẽ tự động bị đăng xuất
- AccessToken: 1 giờ, RefreshToken: 7 ngày (sliding window), Session tối đa: 30 ngày
- Password được verify bằng `bcrypt.compare()` (khi user không tồn tại hoặc chưa có password, hệ thống vẫn chạy `bcrypt.compare()` với dummy hash và trả về `401 Invalid email or password` để chống enumeration)
- Refresh token được pre-hash bằng SHA-256 (64 ký tự hex, tránh giới hạn 72 bytes của bcrypt) rồi hash với bcrypt (salt rounds = 10) trước khi lưu vào database

---

### 3. Logout (Đăng xuất)

Đăng xuất khỏi thiết bị hiện tại và xóa session.

**Endpoint**: `POST /auth/logout`

**Authentication**: Required (Bearer Token)

#### Headers

```
Authorization: Bearer {accessToken}
```

#### Request Body (Optional)

```json
{
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

| Field        | Type   | Required | Description                                                                                                                   |
| ------------ | ------ | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| refreshToken | string | No       | Refresh token đang lưu ở client. Nếu không truyền hoặc không hợp lệ, API sẽ tự thu hồi phiên JWT hiện tại (`user.sessionId`). |

#### Response

**Success (200 OK)**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Operation completed successfully",
  "data": null,
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/logout"
}
```

**Error Responses**

- **401 Unauthorized**: Access token không hợp lệ hoặc hết hạn

```json
{
  "success": false,
  "statusCode": 401,
  "message": "Unauthorized",
  "error": "Unauthorized",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/logout"
}
```

#### cURL Examples

**Using Authorization header:**

```bash
curl -X POST http://localhost:3000/auth/logout \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_ACCESS_TOKEN" \
  -d '{
    "refreshToken": "YOUR_REFRESH_TOKEN"
  }'
```

#### Notes

- **Token Method**: Cần truyền refresh token trong body
- **Token Verification**: Pre-hash refresh token bằng SHA-256 (64 ký tự hex) rồi dùng `bcrypt.compare()` để so sánh với hash trong database
- Chỉ xóa phiên đăng nhập của thiết bị hiện tại (dựa vào refresh token)
- Các thiết bị khác vẫn giữ phiên đăng nhập
- Frontend xóa token khỏi localStorage sau khi logout thành công
- Session record được xóa khỏi database

---

### 4. Refresh Token (Làm mới token)

Sử dụng refresh token trong request body để lấy cặp access token và refresh token mới.

**Endpoint**: `POST /auth/refresh`

**Authentication**: Không yêu cầu (Public)

#### Request Body

```json
{
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

| Field        | Type   | Required | Description                     |
| ------------ | ------ | -------- | ------------------------------- |
| refreshToken | string | Yes      | Refresh token đang lưu ở client |

#### Response

**Success (200 OK)**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Operation completed successfully",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  },
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/refresh"
}
```

Tokens mới được trả về trong response body; frontend phải ghi đè cả hai token trong localStorage.

| Field        | Type   | Description                                    |
| ------------ | ------ | ---------------------------------------------- |
| accessToken  | string | JWT token mới để xác thực các API requests     |
| refreshToken | string | Refresh token mới (token cũ đã bị vô hiệu hóa) |

**Error Responses**

- **400 Bad Request**: Refresh token không được cung cấp

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Refresh token not provided",
  "error": "Bad Request",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/refresh"
}
```

- **401 Unauthorized**: Refresh token không hợp lệ

```json
{
  "success": false,
  "statusCode": 401,
  "message": "Invalid refresh token",
  "error": "Unauthorized",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/refresh"
}
```

- **401 Unauthorized**: Phát hiện tái sử dụng refresh token (reuse detection)

```json
{
  "success": false,
  "statusCode": 401,
  "message": "Refresh token reuse detected",
  "error": "Unauthorized",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/refresh"
}
```

- **401 Unauthorized**: Refresh token hết hạn

```json
{
  "success": false,
  "statusCode": 401,
  "message": "Refresh token has expired",
  "error": "Unauthorized",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/refresh"
}
```

- **401 Unauthorized**: Session đã vượt quá giới hạn 30 ngày

```json
{
  "success": false,
  "statusCode": 401,
  "message": "Session has expired",
  "error": "Unauthorized",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/auth/refresh"
}
```

#### cURL Examples

**Using request body:**

```bash
curl -X POST http://localhost:3000/auth/refresh \
  -H "Content-Type: application/json" \
  -d '{
    "refreshToken": "YOUR_REFRESH_TOKEN"
  }'
```

#### Notes

- **Token Input**: Lấy refresh token từ request body
- **Token Rotation (Atomic Compare-and-Swap)**: Mỗi lần refresh, token cũ được xoay vòng bằng `updateMany` khớp với `refreshTokenHash` trước đó (session giữ nguyên ID). Nếu `refreshTokenHash` không khớp (phát hiện tái sử dụng token hoặc race condition), session sẽ bị thu hồi (revoke) và trả về `401 Refresh token reuse detected`
- **Token Hashing**: Refresh token mới được pre-hash bằng SHA-256 (64 ký tự hex, tránh giới hạn 72 bytes của bcrypt) rồi hash bằng bcrypt (salt rounds = 10) trước khi lưu vào database
- **Session Preservation**: Session ID được giữ nguyên khi refresh, chỉ update `refreshTokenHash`, `lastUsedAt`, và `expiresAt` theo sliding 7 ngày
- **Absolute Session Expiry**: Dù refresh liên tục, session vẫn bị chặn sau 30 ngày kể từ lúc tạo
- **Response Tokens**: Trả về tokens mới trong response body để frontend cập nhật localStorage
- **Device Info Update**: Thông tin thiết bị được cập nhật nếu có deviceInfo mới trong request
- **Token Validation**: Verify JWT trước, sau đó pre-hash token bằng SHA-256 và dùng `bcrypt.compare()` để so khớp với `refreshTokenHash` của session trong database
- **Error Handling**: Khi có lỗi (invalid/expired token), frontend xóa tokens local và yêu cầu đăng nhập lại
- **Expired Session Cleanup**: Session hết hạn được tự động xóa khỏi database
- **JWT First**: Verify JWT signature trước, sau đó mới compare hash trong database
- AccessToken mới: 1 giờ, RefreshToken mới: 7 ngày, Session tối đa: 30 ngày
- Both new tokens contain the same `sessionId` as the old one

---

## Token Information

### Access Token

- **Thuật toán**: HS256 (HMAC with SHA-256)
- **Thời gian sống**: 1 giờ
- **Client Storage Key**: `accessToken` trong localStorage
- **Secret**: `JWT_SECRET` (environment variable)
- **Payload**:
  ```json
  {
    "sub": "userId",
    "sessionId": "clx1234567890abcdefghij",
    "jti": "550e8400-e29b-41d4-a716-446655440000",
    "iat": 1699286400,
    "exp": 1699290000
  }
  ```

### Refresh Token

- **Thuật toán**: HS256 (HMAC with SHA-256)
- **Thời gian sống**: 7 ngày (sliding window, được cấp lại khi refresh)
- **Client Storage Key**: `refreshToken` trong localStorage
- **Secret**: `JWT_REFRESH_SECRET` (environment variable)
- **Lưu trữ**: Database (bảng Session)
- **Token Rotation**: Được áp dụng khi refresh
- **Payload**:
  ```json
  {
    "sub": "userId",
    "sessionId": "clx1234567890abcdefghij",
    "jti": "660e8400-e29b-41d4-a716-446655440001",
    "iat": 1699286400,
    "exp": 1700150400
  }
  ```

**Session ID trong JWT**:

- Session ID được tự động embed vào cả access token và refresh token
- Sử dụng để identify session hiện tại khi gọi API (VD: GET /users/sessions)
- Không cần truyền refresh token riêng để xác định "current session"
- Session ID được tạo khi login hoặc OAuth, và giữ nguyên khi refresh token

**Refresh Token Validation Flow**:

1. **Input Source**: Lấy refresh token từ request body
2. **JWT Verification**: Verify JWT signature với `JWT_REFRESH_SECRET` và lấy userId từ payload
3. **Database Lookup**: Tìm session theo `sessionId` trong refresh token
4. **Hash Comparison**: Pre-hash refresh token bằng SHA-256 (64 ký tự hex) rồi dùng `bcrypt.compare()` để so sánh với `refreshTokenHash` của session đó
5. **Expiration Check**: Kiểm tra `expiresAt` và `absoluteExpiresAt` của session tìm được
6. **Token Generation**: Tạo cặp access/refresh token mới với cùng `sessionId` (kèm `jti` UUID mới)
7. **Hash New Token**: Pre-hash refresh token mới bằng SHA-256 (64 ký tự hex) rồi hash bằng bcrypt (salt rounds = 10)
8. **Atomic Session Update (Compare-and-Swap)**: Cập nhật session bằng `updateMany` khớp với `refreshTokenHash` trước đó cùng thông tin device; nếu không có dòng nào được cập nhật (hash đã thay đổi), thu hồi (revoke) session và trả về `401 Refresh token reuse detected`
9. **Response**: Trả về tokens mới trong response body
10. **Client Update**: Frontend ghi đè tokens trong localStorage
11. **Error Cleanup**: Frontend xóa tokens local và xóa session không hợp lệ nếu cần

---

## Security Features

### Password Hashing

- **Algorithm**: bcrypt
- **Salt Rounds**: 12 (high security cho passwords)
- **Computation Time**: ~300-500ms per hash

### Refresh Token Hashing

- **Algorithm**: SHA-256 pre-hash (64 ký tự hex, tránh giới hạn 72 bytes của bcrypt) + bcrypt
- **Salt Rounds**: 10 (balanced security cho refresh tokens)
- **Storage**: Hash được lưu trong database thay vì plain text
- **Verification**: Pre-hash token bằng SHA-256 rồi dùng `bcrypt.compare()` để so sánh với hash
- **Security Benefit**: Ngăn chặn token theft nếu database bị compromised và tránh cắt cụt JWT dài hơn 72 bytes

### Rate Limiting

| Endpoint            | Limit                               |
| ------------------- | ----------------------------------- |
| POST /auth/register | 5 requests / 15 phút                |
| POST /auth/login    | 10 requests / 15 phút               |
| POST /auth/refresh  | 30 requests / phút                  |
| POST /auth/logout   | Global default: 100 requests/minute |

**Note**: The global default is 100 requests per 60 seconds. Register, login, and refresh override it with stricter endpoint-specific limits.

### CORS Configuration

- **Origins**: Cấu hình qua `CORS_ORIGIN` environment variable (phải match chính xác)
- **Allowed Headers**: `Content-Type`, `Authorization`, `X-Client-Type`, `X-Device-Model`, `X-Device-Mobile`, `X-Device-Platform`
- **Methods**: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`

### Session Management

- **Số phiên đăng nhập đồng thời tối đa**: 12 sessions (AUTH_CONSTANTS.MAX_CONCURRENT_SESSIONS)
- **Khi vượt quá giới hạn**: Tự động đăng xuất phiên cũ nhất (dựa theo `lastUsedAt` field)
- **Thông tin lưu trữ trong Session table**:
  - `refreshTokenHash`: JWT refresh token được pre-hash bằng SHA-256 (64 ký tự hex) rồi hash bằng bcrypt (salt rounds = 10) trước khi lưu vào database
  - `userId`: User ID (foreign key)
  - `expiresAt`: Thời gian hết hạn của session
  - `deviceName`: Tên thiết bị (extracted from User-Agent)
  - `deviceType`: Loại thiết bị (Desktop, Mobile, Tablet)
  - `ipAddress`: IP address của request
  - `userAgent`: Full User-Agent string
  - `lastUsedAt`: Timestamp lần cuối sử dụng token
  - `createdAt`: Timestamp tạo session
- **Session Cleanup**: Tự động xóa sessions hết hạn khi refresh token và bởi cleanup job định kỳ
- **Refresh Token Security**: Refresh token được pre-hash bằng SHA-256 (64 ký tự hex, tránh giới hạn 72 bytes của bcrypt) rồi hash với bcrypt (10 rounds) trước khi lưu vào database. Khi verify, token từ client được pre-hash bằng SHA-256 trước khi dùng `bcrypt.compare()` với hash trong database
- **Absolute Expiry Field**: Session có thêm `absoluteExpiresAt` để giới hạn đăng nhập tối đa 30 ngày

### JWT Strategy

- **Token Source**: Authorization header (`Bearer {token}`)
- **Secret Requirement**: `JWT_SECRET` là bắt buộc khi khởi động ứng dụng (không có giá trị fallback mặc định)
- **Validation Steps**:
  1. Extract token từ Authorization header
  2. Verify JWT signature với `JWT_SECRET`
  3. Check token expiration
  4. Validate payload structure (bắt buộc phải có cả `sub` và `sessionId`)
  5. Truy vấn `prisma.session.findUnique({ where: { id: payload.sessionId } })` kèm thông tin `user` (`id`, `isActive`)
  6. Kiểm tra session tồn tại, `session.userId === payload.sub`, và chưa quá hạn cả `expiresAt` lẫn `absoluteExpiresAt`
  7. Kiểm tra `session.user` tồn tại và `session.user.isActive === true`
  8. Return `{ id: session.user.id, sessionId: session.id }`
- **Error Status**: Tất cả lỗi xác thực trong `JwtStrategy` (user không tồn tại, tài khoản bị vô hiệu hóa, hoặc session không hợp lệ / đã hết hạn) đều trả về **`401 Unauthorized`** (không phải `403 Forbidden`)
- **Payload Structure**:
  ```json
  {
    "sub": "user-id-uuid",
    "sessionId": "session-id-uuid",
    "jti": "550e8400-e29b-41d4-a716-446655440000",
    "iat": 1699286400,
    "exp": 1699290000
  }
  ```
- **Guards**: `JwtAuthGuard` sử dụng strategy này để protect routes
- **Current User Decorator**: `@CurrentUser()` returns user object với `sessionId` field

---

## Common Response Codes

| Status Code | Description                                      |
| ----------- | ------------------------------------------------ |
| 200         | OK - Request successful                          |
| 201         | Created - Resource created successfully          |
| 400         | Bad Request - Invalid input data                 |
| 401         | Unauthorized - Invalid or missing authentication |
| 409         | Conflict - Resource already exists               |
| 429         | Too Many Requests - Rate limit exceeded          |
| 500         | Internal Server Error - Server error             |

---

## Troubleshooting

### "Invalid email or password"

- Check email and password are correct
- Ensure email is verified (check `isEmailVerified` status)
- Check if account uses password login (not Google-only)

### "Account has been disabled"

- Contact administrator to re-enable account
- Check `isActive` field in database

### "Refresh token has expired"

- User needs to login again
- Refresh tokens expire after 7 days of inactivity
- Session vẫn có thể bị buộc đăng xuất sau 30 ngày kể từ lúc login đầu tiên
- Clear stored tokens and redirect to login

### "Too many requests"

- Wait 15 minutes before retrying
- Register: 5 attempts limit
- Login: 10 attempts limit
