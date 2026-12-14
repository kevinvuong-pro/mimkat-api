# Email Verification API Documentation

## Overview

API xác thực email người dùng khi đăng ký tài khoản yêu cầu xác minh. Email xác thực được gửi tự động sau khi đăng ký nếu `ENABLE_SIGNUP_EMAIL_VERIFICATION=true` (mặc định), và có thể được gửi lại nếu cần. Khi đặt biến này thành `false`, tài khoản đăng ký bằng email và mật khẩu được đánh dấu đã xác thực ngay và không nhận email xác thực.

**Base URL**: `/verification`

---

## Endpoints

### 1. Verify Email (Xác thực email)

Xác thực email của người dùng thông qua token được gửi qua email. Token được hash và lưu trữ an toàn trong database.

**Primary Endpoint**: `POST /verification/email` (khuyến nghị — tránh lộ token trên URL/log)
**Legacy Alias**: `GET /verification/email?token=...` (giữ tương thích ngược; `HttpExceptionFilter` tự động redact `token` trong log/error path)

**Authentication**: Không yêu cầu (Public)

**Rate Limit**: 15 requests / 15 phút (áp dụng cho cả `POST` và `GET`)

#### Request Body (`POST /verification/email`)

```json
{
  "token": "a1b2c3d4e5f6..."
}
```

| Field | Type   | Required | Description                            |
| ----- | ------ | -------- | -------------------------------------- |
| token | string | Yes      | Token xác thực (64 ký tự hex) từ email |

#### Query Parameters (Legacy `GET /verification/email`)

| Parameter | Type   | Required | Description                            |
| --------- | ------ | -------- | -------------------------------------- |
| token     | string | Yes      | Token xác thực (64 ký tự hex) từ email |

#### Response

**Success (200 OK)**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Operation completed successfully",
  "data": null,
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/email"
}
```

**Error Responses**

- **400 Bad Request**: Token không hợp lệ hoặc thiếu

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Invalid or expired verification token",
  "error": "Bad Request",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/email"
}
```

#### cURL Example

```bash
curl -X POST "http://localhost:3000/verification/email" \
  -H "Content-Type: application/json" \
  -d '{"token": "YOUR_VERIFICATION_TOKEN"}'
```

#### Notes

- Token được tạo bằng `crypto.randomBytes(32).toString('hex')` (64 ký tự hex)
- SHA-256 digest của token được lưu trong database để tra cứu
- Token có hiệu lực 48 giờ (2880 phút)
- Chỉ áp dụng cho tài khoản đang hoạt động (`isActive = true`) và chưa xác thực (`isEmailVerified = false`)
- Sau khi xác thực thành công, `isEmailVerified = true` và digest cùng thời hạn token bị xóa
- **Security**: Chỉ SHA-256 digest của token được lưu; token ngẫu nhiên có entropy cao và được so khớp qua digest.

### Business Logic

1. **Parse & Digest token**: Kiểm tra `token` không rỗng rồi tạo SHA-256 digest.
2. **Atomic update**: Gọi một lệnh `prisma.user.updateMany` với điều kiện `isEmailVerified: false`, `verificationTokenDigest: tokenDigest`, `verificationTokenExpiry >= now` để đặt `isEmailVerified = true` và xóa `verificationTokenExpiry`, `verificationTokenDigest`.
3. **Check result**: Nếu `updated.count === 0`, ném `400 Bad Request ("Invalid or expired verification token")`.
4. **Return success**: Response thành công có `data: null`; user có thể đăng nhập.

---

### 2. Resend Verification Email (Gửi lại email xác thực)

Gửi lại email xác thực cho người dùng chưa xác thực email. Tạo token mới và gửi email xác thực.

**Endpoint**: `POST /verification/resend`

**Rate Limit**: 12 requests / 1 giờ (3600 seconds)

**Authentication**: Không yêu cầu (Public)

#### Request Body

```json
{
  "email": "user@example.com"
}
```

| Field | Type   | Required | Validation         | Description                |
| ----- | ------ | -------- | ------------------ | -------------------------- |
| email | string | Yes      | Valid email format | Email cần gửi lại xác thực |

#### Response

**Success (200 OK)**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Operation completed successfully",
  "data": null,
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/resend"
}
```

> **Cooldown:** Áp dụng cooldown 60 giây trước khi ghi đè token xác thực mới nếu token hiện tại vừa được phát hành.

**Error Responses**

- **400 Bad Request**: Định dạng email không hợp lệ (validation error)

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
      "message": "Please provide a valid email address"
    }
  ],
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/resend"
}
```

> **Anti-enumeration**: Khi email không tồn tại (`!user`), email đã được xác thực (`user.isEmailVerified === true`), hoặc tài khoản bị vô hiệu hóa (`!user.isActive`), API **không trả về lỗi** mà trả về `200 OK` (âm thầm bỏ qua việc gửi email) để ngăn chặn lộ trạng thái tài khoản / xác thực email.

- **429 Too Many Requests**: Vượt quá rate limit

```json
{
  "success": false,
  "statusCode": 429,
  "message": "Too many requests",
  "error": "Too Many Requests",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/resend"
}
```

#### cURL Example

```bash
curl -X POST http://localhost:3000/verification/resend \
  -H "Content-Type: application/json" \
  -d '{
    "email": "user@example.com"
  }'
```

#### Notes

- Tạo token mới mỗi lần gửi lại (token cũ bị thay thế)
- Token mới có hiệu lực 48 giờ từ thời điểm tạo
- Rate limit (12 requests/hour) ngăn spam email
- Nếu đưa job gửi email vào queue thất bại, log error và vẫn trả về `200 OK` (silent fail để chống account enumeration)
- **Chống enumeration**: Nếu `!user || user.isEmailVerified || !user.isActive`, `resendVerificationEmail` trả về `200 OK` một cách âm thầm (không gửi email và không throw lỗi) để không tiết lộ tài khoản tồn tại hay trạng thái xác thực
- Chỉ lưu SHA-256 digest (`verificationTokenDigest`) trong database để tra cứu trực tiếp

### Business Logic

1. **Find user**: Query user bằng email
2. **Check eligibility (silent return)**: Nếu `!user || user.isEmailVerified || !user.isActive` → return ngay và trả `200 OK` (không gửi email)
3. **Generate token**: Tạo random 32-byte token (64 hex chars)
4. **Digest token**: Tạo SHA-256 digest từ token
5. **Set expiry**: 48 hours from now
6. **Update database**: Lưu `verificationTokenDigest` và `verificationTokenExpiry`
7. **Send email**: Gửi verification email với plain token
8. **Return success**: Response không chứa token vì security

---

## Security Features

### Token Generation

```typescript
// Generate random 32-byte token (64 hex characters)
const verificationToken = crypto.randomBytes(32).toString('hex');

// Store only the SHA-256 digest in the database
const verificationTokenDigest = crypto.createHash('sha256').update(verificationToken).digest('hex');
```

### Token Storage

- **Plain token**: Gửi qua email (1 lần duy nhất)
- **SHA-256 digest**: Lưu trong database để tra cứu
- **Expiry**: 48 giờ từ thời điểm tạo

### Verification Process

1. User nhận email với plain token
2. User click link verification
3. Backend nhận plain token từ query parameter
4. Tạo SHA-256 digest từ plain token và tra cứu trực tiếp qua `verificationTokenDigest`
5. Nếu khớp, chưa xác thực (`isEmailVerified = false`) và chưa hết hạn → xác thực thành công
6. Xóa `verificationTokenDigest` và `verificationTokenExpiry` khỏi database

---

## Common Errors

### Token Expired

**Scenario**: User click link sau 48 giờ

**Response**:

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Invalid or expired verification token",
  "error": "Bad Request",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/email"
}
```

**Solution**: Sử dụng endpoint `POST /verification/resend`

### Email Already Verified / User Not Found / Inactive Account (Resend)

**Scenario**: Gọi `POST /verification/resend` cho email không tồn tại, email đã xác thực, hoặc tài khoản bị vô hiệu hóa (`!user || user.isEmailVerified || !user.isActive`)

**Response**: Trả về `200 OK` như bình thường (`data: null`) nhưng không gửi email, nhằm chống enumeration.

**Solution**:

- Nếu tài khoản đã xác thực, user có thể đăng nhập trực tiếp
- Nếu email chưa nhận được, kiểm tra lại địa chỉ email hoặc thư mục spam

---

## Email Template

### Verification Email Content

**Subject**: "Verify Your Email Address"

**Email Body** (simplified):

```
Hi there,

Thanks for signing up! Please verify your email address by clicking the link below:

{FRONTEND_URL}/verify-email?token={VERIFICATION_TOKEN}

This link will expire in 48 hours.

If you didn't create an account, you can safely ignore this email.

Thanks,
The Team
```

**Variables**:

- `{FRONTEND_URL}`: Extracted from request headers (Origin or Referer), fallback to origin đầu tiên trong `CORS_ORIGIN` (mặc định `http://localhost:3001`)
- `{VERIFICATION_TOKEN}`: 64-character hex string (plain text, not hashed)

---

## Use Cases

### Use Case 1: Normal Registration Flow

1. User đăng ký với email + password
2. Backend tạo user với `isEmailVerified = false`
3. Backend gửi verification email với token
4. User nhận email và click link
5. Frontend extract token và call `/verification/email?token=...`
6. Backend verify token → set `isEmailVerified = true`
7. User được redirect đến login page
8. User có thể login thành công

---

### Use Case 2: Token Expired

1. User đăng ký nhưng không verify trong 48 giờ
2. User click verification link
3. Backend check: token expired
4. Return error "Invalid or expired verification token"
5. Frontend hiển thị error với "Resend" button
6. User click "Resend Verification Email"
7. Frontend call `POST /verification/resend`
8. Backend tạo token mới và gửi email
9. User nhận email mới và verify thành công

---

### Use Case 3: Tried Login Without Verification

1. `ENABLE_SIGNUP_EMAIL_VERIFICATION=true`: user đăng ký nhưng chưa xác thực email
2. User cố gắng login
3. Backend check: `isEmailVerified = false`
4. Return error "Please verify your email address before logging in"
5. Frontend show verification prompt với email address
6. User click "Resend Verification Email"
7. Call resend endpoint
8. User verify email và login thành công

---

### Use Case 4: Lost Verification Email

1. User đăng ký nhưng không tìm thấy verification email
2. User vào resend verification page
3. Nhập email address
4. Call `POST /verification/resend`
5. Check spam folder
6. Receive new email và verify

---

## Troubleshooting

### Problem: Verification email không đến

**Causes**:

- Email trong spam folder
- Email service down
- Invalid email address
- Email sending failed

**Solutions**:

- Check spam/junk folder
- Use resend verification
- Verify email address correct
- Check server logs cho email errors

### Problem: Token không work

**Causes**:

- Token expired (> 48h)
- Token đã được sử dụng
- Token incorrect (copy/paste error)
- User đã verified

**Solutions**:

- Use resend verification để get new token
- Check token trong URL (không có extra spaces/characters)
- Verify user chưa verified

### Problem: Email đã được xác thực nhưng user vẫn bấm link cũ hoặc bấm gửi lại

**Cause**: Token đã bị xóa sau lần xác thực đầu tiên nên `GET /verification/email` trả về `400 ("Invalid or expired verification token")`, còn `POST /verification/resend` trả về `200 OK` âm thầm (không gửi email) để chống account enumeration.

**Solution**: User có thể đăng nhập trực tiếp, không cần xác thực lại.

### Problem: Rate limit exceeded

**Cause**: Resend quá 12 lần trong 1 giờ

**Solution**:

- Đợi 1 giờ
- Check spam folder thay vì resend
- Contact support nếu cần

---

## Related Endpoints

- **POST /auth/register**: Tạo user; gửi verification email khi `ENABLE_SIGNUP_EMAIL_VERIFICATION=true`
- **POST /auth/login**: Check `isEmailVerified` trước khi cho phép login
- **GET /users/me**: Return `isEmailVerified` status

---

## Notes

- **Automatic Sending**: Verification email được gửi sau register khi `ENABLE_SIGNUP_EMAIL_VERIFICATION=true`
- **Required for Login**: User phải verify email trước khi login khi `ENABLE_SIGNUP_EMAIL_VERIFICATION=true`
- **Token Format**: 64 hex characters (32 bytes random)
- **Token Storage**: Lưu SHA-256 digest (`verificationTokenDigest`) trong database
- **Expiry**: 48 hours from creation
- **Security**: Token rotation (mỗi lần resend tạo token mới)
- **Performance**: Tra cứu trực tiếp qua unique index của `verificationTokenDigest`
- **Email Service**: Đưa job vào `MailQueueService` (BullMQ/Redis), sau đó `MailProcessor` gửi qua `MailService` (Nodemailer)
- **Anti-Enumeration**: `POST /verification/resend` trả về `200 OK` âm thầm khi `!user || user.isEmailVerified || !user.isActive` để ngăn chặn lộ thông tin tài khoản hoặc trạng thái xác thực email
