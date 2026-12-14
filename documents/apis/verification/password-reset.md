# Password Reset API Documentation

## Overview

API đặt lại mật khẩu cho người dùng quên mật khẩu. Chỉ áp dụng cho tài khoản có password (tài khoản local hoặc tài khoản đã liên kết local login).

**Base URL**: `/verification`

---

## Endpoints

### 1. Forgot Password (Quên mật khẩu)

Gửi email chứa link đặt lại mật khẩu cho tài khoản đang hoạt động có password. Với email không tồn tại, tài khoản OAuth-only (không có password), hoặc tài khoản bị vô hiệu hóa, API vẫn trả về `200 OK` âm thầm (không gửi email) để ngăn chặn account enumeration.

**Endpoint**: `POST /verification/forgot-password`

**Rate Limit**: 3 requests / 1 giờ (3600000 milliseconds)

**Authentication**: Không yêu cầu (Public)

#### Request Body

```json
{
  "email": "user@example.com"
}
```

| Field | Type   | Required | Validation         | Description                |
| ----- | ------ | -------- | ------------------ | -------------------------- |
| email | string | Yes      | Valid email format | Email cần đặt lại mật khẩu |

#### Response

**Success (200 OK)** - Luôn trả về `200 OK` với mọi email hợp lệ về mặt định dạng (chống enumeration). Email chỉ được gửi thực tế khi tài khoản tồn tại, đang hoạt động (`isActive = true`) và có password; nếu gửi email lỗi, lỗi được log và không làm đổi response thành lỗi.

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Operation completed successfully",
  "data": null,
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/forgot-password"
}
```

**Behavior thực tế**:

- **Khi user TỒN TẠI, đang active (`isActive = true`) và có password hoặc tài khoản Google (`googleId`)**: Email được gửi thực tế (tôn trọng cooldown 60 giây giữa các lần tạo token mới), trả về `200 OK`
- **Khi user KHÔNG TỒN TẠI (`!user`), KHÔNG CÓ PASSWORD VÀ KHÔNG CÓ GOOGLE (`!user.password && !user.googleId`), hoặc BỊ VÔ HIỆU HÓA (`!user.isActive`)**: Không tạo token, không gửi email, trả về `200 OK` âm thầm (`data: null`) để chống account enumeration (không còn ném `400 Bad Request`).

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
  "path": "/verification/forgot-password"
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
  "path": "/verification/forgot-password"
}
```

#### cURL Example

```bash
curl -X POST http://localhost:3000/verification/forgot-password \
  -H "Content-Type: application/json" \
  -d '{
    "email": "user@example.com"
  }'
```

#### Notes

- Hỗ trợ cả tài khoản email/password và tài khoản Google OAuth (cho phép user Google-only thiết lập thêm mật khẩu)
- Áp dụng cooldown 60 giây trước khi ghi đè token reset mới nếu vừa có token được phát hành
- Token có hiệu lực 1 giờ (ngắn hơn email verification để tăng bảo mật)
- Nếu gửi email thất bại, log error nhưng không throw exception (vẫn return 200)
- Nếu `!user || (!user.password && !user.googleId) || !user.isActive`, API trả về `200 OK` âm thầm (không ném `400 Bad Request`) để chống account enumeration

---

### 2. Reset Password (Đặt lại mật khẩu)

Đặt lại mật khẩu mới sử dụng token từ email.

**Endpoint**: `POST /verification/reset-password`

**Rate Limit**: 10 requests / 1 giờ (3600000 milliseconds)

**Authentication**: Không yêu cầu (Public)

#### Request Body

```json
{
  "token": "a1b2c3d4e5f6...",
  "password": "NewSecurePass123"
}
```

| Field    | Type   | Required | Validation                                                  | Description    |
| -------- | ------ | -------- | ----------------------------------------------------------- | -------------- |
| token    | string | Yes      | Non-empty string (email token is generated as 64 hex chars) | Token từ email |
| password | string | Yes      | 8–72 chars; at least one uppercase, lowercase, and number   | Mật khẩu mới   |

#### Response

**Success (200 OK)**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Operation completed successfully",
  "data": null,
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/reset-password"
}
```

**Error Responses**

- **400 Bad Request**: Token không hợp lệ hoặc hết hạn

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Invalid or expired reset token",
  "error": "Bad Request",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/reset-password"
}
```

- **400 Bad Request**: Password too short

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation failed",
  "error": "Bad Request",
  "errors": [
    {
      "field": "password",
      "constraint": "minLength",
      "message": "Password must be at least 8 characters long"
    }
  ],
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/reset-password"
}
```

- **400 Bad Request**: Password không đủ mạnh (thiếu uppercase/lowercase/number)

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation failed",
  "error": "Bad Request",
  "errors": [
    {
      "field": "password",
      "constraint": "matches",
      "message": "Password must contain at least one uppercase letter, one lowercase letter, and one number"
    }
  ],
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/reset-password"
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
  "path": "/verification/reset-password"
}
```

#### cURL Example

```bash
curl -X POST http://localhost:3000/verification/reset-password \
  -H "Content-Type: application/json" \
  -d '{
    "token": "YOUR_RESET_TOKEN",
    "password": "NewSecurePass123"
  }'
```

#### Business Logic

**Forgot Password Flow (forgotPassword)**:

1. **Lookup User**: Tìm user theo email.
2. **Check Eligibility (Silent Return)**: Nếu `!user || !user.password || !user.isActive`, return ngay và trả về `200 OK` âm thầm (không gửi email, không ném `400 Bad Request`).
3. **Generate Reset Token**: Tạo token ngẫu nhiên 32-byte (64 hex chars).
4. **Digest token**: Tạo SHA-256 digest của token để lưu và tra cứu.
5. **Set Expiry**: Đặt thời hạn 1 giờ.
6. **Update Database**: Lưu `passwordResetTokenDigest` và `passwordResetTokenExpiry`.
7. **Send Email**: Gửi plain token qua email; nếu gửi lỗi, log lỗi nhưng vẫn trả thành công.
8. **Return**: Response thành công có `data: null`.

**Reset Password Flow (resetPassword)**:

1. **Digest token**: Tạo SHA-256 digest.
2. **Find user**: Tra cứu bằng `passwordResetTokenDigest`.
3. **Validate Token & Account Status**: Kiểm tra `user.isActive` và thời hạn token sau khi digest khớp; nếu tài khoản bị vô hiệu hóa hoặc token không hợp lệ/hết hạn sẽ trả `400 Bad Request`.
4. **Hash New Password**: Hash password mới với bcrypt (12 salt rounds).
5. **Atomic Update & Invalidate Sessions (`$transaction`)**: Thực hiện trong cùng một Prisma `$transaction` để tiêu thụ (consume) reset token nguyên tử (cập nhật password hash, xóa `passwordResetTokenDigest` và `passwordResetTokenExpiry`) và xóa toàn bộ sessions của user.
6. **Emit Event**: Phát `SessionRevokedEvent` để thông báo thu hồi phiên đăng nhập.
7. **Return**: Response thành công có `data: null`.

#### Notes

- Sau khi đặt lại mật khẩu thành công:
  - Password cũ bị thay thế bằng password mới (hash bcrypt, salt rounds = 12)
  - **Tất cả sessions hiện tại bị xóa** (security measure)
  - **Session invalidation**: Các session hiện tại bị xóa để buộc đăng nhập lại
  - Token reset bị xóa khỏi database
  - User cần đăng nhập lại với mật khẩu mới
- **Token Security**:
  - Plain token gửi qua email (1 lần)
  - Lưu SHA-256 digest trong DB (`passwordResetTokenDigest`)
  - Password hash sử dụng bcrypt 12 rounds
- **Security Behavior**: Email không tồn tại, tài khoản OAuth-only (`!user.password`), và tài khoản bị vô hiệu hóa (`!user.isActive`) đều trả `200 OK` âm thầm (không gửi email) để ngăn chặn account enumeration.
- **Token lookup**: Tra cứu trực tiếp user theo unique index `passwordResetTokenDigest`, không cần quét toàn bộ users.

---

## Security Features

### Token Generation

```typescript
// Generate random 32-byte token (64 hex characters)
const resetToken = crypto.randomBytes(32).toString('hex');

// Store only the SHA-256 digest in the database
const tokenDigest = crypto.createHash('sha256').update(resetToken).digest('hex');
```

### Token Storage

- **Plain token**: Gửi qua email (1 lần duy nhất)
- **SHA-256 digest**: Lưu trong database để tra cứu (field `passwordResetTokenDigest`)
- **Expiry**: 1 giờ từ thời điểm tạo (field `passwordResetTokenExpiry`)

### Password Hashing

- **Algorithm**: bcrypt
- **Salt Rounds**: 12 (high security)
- **Same as registration**: Đảm bảo consistency

### Session Invalidation

Sau khi đặt lại mật khẩu:

```typescript
// Invalidate all existing sessions
await prisma.session.deleteMany({
  where: { userId: matchedUserId },
});

// Existing sessions are invalidated server-side after password reset
```

**Rationale**: Ngăn attacker sử dụng sessions cũ nếu họ đã chiếm quyền truy cập và force logout ngay lập tức

---

## Common Errors

### Token Expired

**Scenario**: User click link sau 1 giờ

**Response**:

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Invalid or expired reset token",
  "error": "Bad Request",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/reset-password"
}
```

**Solution**: Yêu cầu gửi lại email reset bằng `/verification/forgot-password`

### Non-existent / Inactive Account (Forgot Password)

**Scenario**: Email không tồn tại hoặc tài khoản bị vô hiệu hóa (`!user || (!user.password && !user.googleId) || !user.isActive`) cố đặt lại mật khẩu

**Response**:

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Operation completed successfully",
  "data": null,
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/forgot-password"
}
```

**Note**: Không gửi email thực tế; API trả `200 OK` âm thầm cho tất cả các trường hợp này để chống account enumeration.

**Solution**: Nếu là tài khoản Google-only, hướng dẫn user sử dụng Google login

### Password Too Weak

**Scenario**: Password không đủ requirements (< 8 chars, thiếu uppercase/lowercase/number)

**Response**:

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation failed",
  "error": "Bad Request",
  "errors": [
    {
      "field": "password",
      "constraint": "matches",
      "message": "Password must contain at least one uppercase letter, one lowercase letter, and one number"
    }
  ],
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/verification/reset-password"
}
```

---

## Email Template

### Password Reset Email Content

**Subject**: "Reset Your Password"

**Email Body** (simplified):

```
Hi there,

We received a request to reset your password. Click the link below to create a new password:

{FRONTEND_URL}/reset-password?token={RESET_TOKEN}

This link will expire in 1 hour.

If you didn't request a password reset, you can safely ignore this email. Your password won't be changed.

Thanks,
The Team
```

**Variables**:

- `{FRONTEND_URL}`: Extracted from request headers (Origin or Referer), fallback to origin đầu tiên trong `CORS_ORIGIN` (mặc định `http://localhost:3001`)
- `{RESET_TOKEN}`: 64-character hex string (plain text, not hashed)

**Security Note**: Email nên include warning về phishing và không request password qua email

---

## Use Cases

### Use Case 1: Normal Password Reset Flow

1. User click "Forgot Password" trên login page
2. Nhập email address và submit
3. Backend check: user tồn tại và có password → gửi email
4. User nhận email với reset link
5. User click link → redirect đến reset password page với token
6. User nhập password mới (đủ requirements) và confirm
7. Frontend validate và call reset API
8. Backend verify token → update password → delete all sessions
9. User redirected đến login page
10. User login với password mới thành công

---

### Use Case 2: Token Expired

1. User request password reset
2. User đợi > 1 giờ trước khi click link
3. User click reset link
4. Frontend extract token và call API
5. Backend check: token expired
6. Return error "Invalid or expired reset token"
7. Frontend show error với "Request New Link" button
8. User click button → redirect đến forgot password page
9. User request new reset email
10. User complete reset với token mới

---

### Use Case 3: OAuth Account Tries Reset

1. User có Google-only account (không có password)
2. User quên và cố reset password
3. User nhập email vào forgot password form
4. Backend check: user không có password field
5. Trả về `200 OK` âm thầm (không gửi email) để chống account enumeration
6. User không nhận email (vì không eligible)
7. User thử login → nhớ ra dùng Google
8. User login với Google successfully

---

### Use Case 4: Multiple Reset Requests

1. User request reset password (lần 1)
2. User request lại (lần 2) - token cũ bị overwrite
3. User request lần 3
4. User cố request lần 4 → hit rate limit
5. Backend return 429 Too Many Requests
6. Frontend show "Too many requests, wait 1 hour"
7. User check email và dùng token từ request lần 3
8. Reset thành công

---

### Use Case 5: Password Validation Failed

1. User request và receive reset email
2. User click link và nhập password: "password123" (no uppercase)
3. Frontend show error: "Must contain uppercase letter"
4. User try "Password" (too short)
5. Frontend show error: "Must be at least 8 characters"
6. User enter "Password123" (valid)
7. Submit → backend validate và accept
8. Password reset successful

---

## Troubleshooting

### Problem: Reset email không đến

**Causes**:

- Email trong spam folder
- Email service down
- User không có password (OAuth-only account)
- Email address incorrect

**Solutions**:

- Check spam/junk folder
- Verify email address spelling
- Try resend (nếu chưa hit rate limit)
- Check server logs cho email errors
- If OAuth account: use Google login instead

---

### Problem: "Invalid or expired reset token"

**Causes**:

- Token expired (> 1 hour)
- Token đã được sử dụng (one-time use)
- Token incorrect (copy/paste error, extra spaces)
- Multiple reset requests (old token invalidated)

**Solutions**:

- Request new reset email
- Check token trong URL (no extra characters)
- Make sure using latest email
- Copy full token without spaces

---

### Problem: Password validation failed

**Causes**:

- Password < 8 characters
- Missing uppercase letter
- Missing lowercase letter
- Missing number

**Solutions**:

- Use password like "Password123"
- Check validation requirements:
  - ✓ At least 8 characters
  - ✓ One uppercase (A-Z)
  - ✓ One lowercase (a-z)
  - ✓ One number (0-9)

---

### Problem: Rate limit exceeded

**Cause**: Quá nhiều requests (> 3 forgot password hoặc > 10 reset password trong 1 giờ)

**Solutions**:

- Đợi 1 giờ trước khi try again
- Use existing reset link trong email
- Contact support nếu urgent

---

### Problem: "Cannot login after reset"

**Causes**:

- Using old password
- All sessions invalidated (expected behavior)
- Password not saved correctly

**Solutions**:

- Use NEW password vừa set
- Xóa token phía client và đăng nhập lại sau khi reset thành công
- Try reset password again
- Verify password meets requirements

---

### Problem: Multiple devices logged out

**Cause**: All sessions deleted after password reset (security feature)

**Solution**:

- This is expected behavior
- Login again trên tất cả devices với password mới
- Security measure để protect account

---

## Related Endpoints

- **POST /auth/login**: Login với password mới sau reset
- **POST /auth/register**: Tạo account mới (sets initial password)
- **PUT /users/password**: Change password when logged in (requires current password)
- **GET /users/me**: Check user `hasPassword` flag để biết có thể reset không

---

## Notes

- **Automatic Email Sending**: Reset email được gửi automatically sau forgot-password request
- **Token Format**: 64 hex characters (32 bytes random)
- **Token Storage**: Lưu SHA-256 digest (`passwordResetTokenDigest`) trong database
- **Password Storage**: Hashed với bcrypt 12 salt rounds
- **Expiry**: 1 hour from creation (shorter than email verification for security)
- **Security (Anti-Enumeration)**: Trả về `200 OK` âm thầm khi `!user || !user.password || !user.isActive` (không ném `400 Bad Request`) để không tiết lộ trạng thái tài khoản
- **Session Invalidation**: Tất cả sessions bị xóa after reset (force re-login)
- **Performance**: Tra cứu trực tiếp qua unique index của `passwordResetTokenDigest`
- **Email Service**: Enqueues jobs via `MailQueueService` (BullMQ/Redis), processed by `MailProcessor` using `MailService` (Nodemailer)
- **One-Time Use**: Token bị xóa sau successful reset
- **OAuth Accounts**: Chỉ accounts có password field mới có thể reset
