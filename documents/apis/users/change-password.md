# Change Password API Documentation

## Overview

API đổi mật khẩu cho người dùng đã đăng nhập. Hỗ trợ hai trường hợp:

1. **Người dùng đã có mật khẩu** (tài khoản email/password truyền thống): Phải cung cấp mật khẩu hiện tại
2. **Người dùng Google OAuth chưa có mật khẩu**: Có thể đặt mật khẩu mà không cần mật khẩu hiện tại

**Base URL**: `/users`

---

## Endpoint

**Endpoint**: `PUT /users/password`

**Rate Limit**: 10 requests / 1 giờ (3600 seconds)

**Authentication**: Required (`Authorization: Bearer <access_token>`)

### Request Headers

```
Authorization: Bearer <accessToken>
Content-Type: application/json
```

### Request Body

**Đối với người dùng đã có mật khẩu:**

```json
{
  "currentPassword": "OldPassword123",
  "newPassword": "NewPassword456"
}
```

**Đối với người dùng Google OAuth đặt mật khẩu lần đầu:**

```json
{
  "newPassword": "NewPassword456"
}
```

### Request Body Schema

| Field           | Type   | Required                | Validation                                                                               | Description                                                                                            |
| --------------- | ------ | ----------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| currentPassword | string | Conditional (see notes) | MaxLength: 72 (`@MaxLength(72)`)                                                         | Mật khẩu hiện tại. **Bắt buộc** nếu user đã có password. **Không bắt buộc** cho user chưa có password. |
| newPassword     | string | Yes                     | MinLength: 8, MaxLength: 72 (`@MaxLength(72)`), Regex: `^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)` | Mật khẩu mới. Phải có 8-72 ký tự, bao gồm chữ hoa, chữ thường và số.                                   |

### Password Requirements

- Độ dài từ 8 đến 72 ký tự (`@MaxLength(72)` để khớp giới hạn đầu vào của bcrypt)
- Ít nhất một chữ hoa (A-Z)
- Ít nhất một chữ thường (a-z)
- Ít nhất một chữ số (0-9)
- Regex validation: `^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)`

### Business Logic

1. **Find user**: Tìm user bằng userId từ JWT token
2. **Check if user has password**:
   - Nếu `user.password !== null` → User đã có password
   - Nếu `user.password === null` → User chưa có password (Google-only account)
3. **Validate current password** (nếu user đã có password):
   - Check `currentPassword` được cung cấp
   - Verify bằng `bcrypt.compare()`
   - Throw error nếu không match
4. **Allow password setting** (nếu user chưa có password):
   - Không cần `currentPassword`
   - Cho phép set password lần đầu
5. **Hash new password**: Sử dụng `bcrypt.hash()` với 12 salt rounds
6. **Atomic update & invalidate sessions (`$transaction`)**: Cập nhật `user.password` và xóa tất cả sessions của user trong cùng một Prisma `$transaction` để đảm bảo tính nguyên tử (atomic)
7. **Return success**: User phải login lại với password mới

---

## Response

### Success Response (200 OK)

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Resource updated successfully",
  "data": null,
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/users/password"
}
```

Hoặc khi user Google đặt mật khẩu lần đầu:

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Resource updated successfully",
  "data": null,
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/users/password"
}
```

**Note**: Response data luôn là `null`. Không trả về thông tin user hay password.

### Error Responses

**400 Bad Request - Yêu cầu mật khẩu hiện tại**

Trả về khi user đã có password nhưng không cung cấp `currentPassword`.

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Current password is required to change password",
  "error": "Bad Request",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/users/password"
}
```

**400 Bad Request - Mật khẩu hiện tại không đúng**

Trả về khi `currentPassword` không match với password đã lưu trong database.

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Current password is incorrect",
  "error": "Bad Request",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/users/password"
}
```

**401 Unauthorized - User không tồn tại, bị vô hiệu hóa, hoặc session không hợp lệ**

Trả về từ `JwtStrategy` khi userId từ JWT token không tồn tại trong database (user bị xóa), account bị disable, hoặc session không hợp lệ / đã bị đăng xuất.

```json
{
  "success": false,
  "statusCode": 401,
  "message": "User does not exist",
  "error": "Unauthorized",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/users/password"
}
```

hoặc

```json
{
  "success": false,
  "statusCode": 401,
  "message": "Account has been disabled",
  "error": "Unauthorized",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/users/password"
}
```

hoặc

```json
{
  "success": false,
  "statusCode": 401,
  "message": "Session is invalid or has been logged out",
  "error": "Unauthorized",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/users/password"
}
```

**400 Bad Request - Mật khẩu không hợp lệ**

Trả về khi `newPassword` không đáp ứng các yêu cầu validation.

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation failed",
  "error": "Bad Request",
  "errors": [
    {
      "field": "newPassword",
      "constraint": "minLength",
      "message": "Password must be at least 8 characters long",
      "value": "short"
    },
    {
      "field": "newPassword",
      "constraint": "matches",
      "message": "Password must contain at least one uppercase letter, one lowercase letter, and one number",
      "value": "weakpass"
    }
  ],
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/users/password"
}
```

**Possible validation errors**:

- `"New password is required"` - Thiếu newPassword
- `"Password must be at least 8 characters long"` - Dưới 8 ký tự
- `"Password must contain at least one uppercase letter, one lowercase letter, and one number"` - Không đủ yêu cầu

**429 Too Many Requests - Vượt quá rate limit**

```json
{
  "success": false,
  "statusCode": 429,
  "message": "ThrottlerException: Too Many Requests",
  "error": "Too Many Requests",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/users/password"
}
```

---

## Use Cases

### Use Case 1: Người dùng truyền thống đổi mật khẩu

Người dùng đã đăng ký bằng email/password muốn thay đổi mật khẩu.

**Request:**

```bash
curl -X PUT http://localhost:3000/users/password \
  -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." \
  -H "Content-Type: application/json" \
  -d '{
    "currentPassword": "OldPassword123",
    "newPassword": "NewSecurePassword456"
  }'
```

**Response:**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Resource updated successfully",
  "data": null,
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/users/password"
}
```

---

### Use Case 2: Người dùng Google OAuth đặt mật khẩu

Người dùng ban đầu đăng nhập bằng Google muốn đặt mật khẩu để sử dụng đăng nhập email/password.

**Request:**

```bash
curl -X PUT http://localhost:3000/users/password \
  -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." \
  -H "Content-Type: application/json" \
  -d '{
    "newPassword": "NewSecurePassword456"
  }'
```

**Response:**

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Resource updated successfully",
  "data": null,
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/users/password"
}
```

---

### Use Case 3: Người dùng nhập sai mật khẩu hiện tại

Người dùng cố gắng đổi mật khẩu nhưng nhập sai mật khẩu hiện tại.

**Request:**

```bash
curl -X PUT http://localhost:3000/users/password \
  -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." \
  -H "Content-Type: application/json" \
  -d '{
    "currentPassword": "WrongPassword123",
    "newPassword": "NewSecurePassword456"
  }'
```

**Response:**

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Current password is incorrect",
  "error": "Bad Request",
  "timestamp": "2025-11-12T10:00:00.000Z",
  "path": "/users/password"
}
```

---

## Security Considerations

1. **Xác thực mật khẩu hiện tại**: Đối với người dùng đã có mật khẩu, hệ thống yêu cầu mật khẩu hiện tại để ngăn chặn thay đổi mật khẩu trái phép nếu ai đó truy cập được phiên đăng nhập.

2. **Password Hashing**: Mật khẩu được hash bằng bcrypt với 12 salt rounds trước khi lưu trữ.

3. **Rate Limiting**: Endpoint được giới hạn ở 10 requests/giờ.

4. **Yêu cầu Token**: Yêu cầu JWT access token hợp lệ, đảm bảo chỉ người dùng đã xác thực mới có thể đổi mật khẩu.

5. **Session Invalidation**: Sau khi thay đổi mật khẩu thành công, tất cả phiên đăng nhập trên mọi thiết bị sẽ bị xóa để bảo mật và buộc đăng nhập lại với mật khẩu mới.

6. **Người dùng Google OAuth**: Người dùng đăng nhập bằng Google mà chưa có mật khẩu có thể đặt mật khẩu mà không cần mật khẩu hiện tại, cho phép họ sử dụng đăng nhập email/password trong tương lai.

7. **JWT Token Required**: Endpoint yêu cầu access token hợp lệ trong `Authorization` header để xác định user.

---

## Common Errors and Solutions

### Error: "Current password is required"

**Cause**: User đã có password nhưng không cung cấp `currentPassword`

**Solution**:

- Check `user.hasPassword` flag từ profile API
- Nếu `true`, require current password field
- Validate trước khi submit

### Error: "Current password is incorrect"

**Cause**: User nhập sai current password

**Solution**:

- Show clear error message
- Allow retry (trong rate limit)
- Suggest "Forgot Password" nếu user không nhớ

### Error: Rate limit exceeded

**Cause**: Quá 10 attempts trong 1 giờ

**Solution**:

- Show remaining time cho user
- Implement exponential backoff
- Consider using forgot password flow instead

### Error: Validation failed

**Cause**: New password không meet requirements

**Solution**:

- Show real-time validation
- Highlight which requirements are missing
- Provide clear password rules upfront

---

## Related Endpoints

- **GET /users/me**: Get user profile (includes `hasPassword` flag)
- **POST /verification/forgot-password**: Reset password via email (alternative to change password)
- **GET /users/sessions**: View active sessions
- **DELETE /users/sessions**: Logout all devices (similar effect to password change)

---

## Notes

- **QUAN TRỌNG**: Việc cập nhật mật khẩu và xóa TẤT CẢ các phiên đăng nhập trên mọi thiết bị (`prisma.session.deleteMany({ where: { userId } })`) được thực hiện nguyên tử trong một Prisma `$transaction` để đảm bảo bảo mật.
- **Session invalidation**: Các session hiện tại bị xóa để buộc đăng nhập lại.
- Người dùng sẽ cần đăng nhập lại bằng mật khẩu mới trên tất cả thiết bị.
- Hành vi này giống với endpoint `POST /verification/reset-password` để đảm bảo tính nhất quán về bảo mật.
- Validation mật khẩu tuân theo các quy tắc mạnh như đặt lại mật khẩu (MinLength: 8, MaxLength: 72, Regex: uppercase + lowercase + number).
- **Google OAuth Users**: Có thể set password lần đầu mà không cần current password. Sau đó có thể login bằng cả Google VÀ email/password.
- **Dual Login Method**: Sau khi Google user set password, họ có 2 options: login bằng Google OAuth hoặc email/password.
- Rate limit: 10 attempts per hour (3600000ms) để prevent brute force.
- Password được hash bằng bcrypt với 12 salt rounds trước khi lưu database.
