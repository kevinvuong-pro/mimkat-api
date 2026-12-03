# Phân quyền theo vai trò (RBAC)

API sử dụng các model `Role`, `Permission`, `UserRole` và `RolePermission` trong
`prisma/schema.prisma`. Mỗi quyền được xác định bằng cặp `resource/action`.
Ví dụ, `roles/read` cho phép xem danh sách vai trò. `*/*` đại diện cho tất cả
quyền và chỉ được dùng cho vai trò `system-admin`.

## Khởi tạo

Chạy migration Prisma `20261203000000_add_rbac`. Migration này tạo các vai trò
mặc định `system-admin`, `admin`, `user` cùng danh mục quyền quản trị RBAC ban
đầu. Các tài khoản hiện có được gán vai trò `user`. Tài khoản đăng ký mới bằng
email hoặc Google cũng tự động nhận vai trò `user`.

Migration không tự chọn tài khoản làm quản trị viên hệ thống đầu tiên. Sau khi
xác định tài khoản đáng tin cậy, hãy gán vai trò này thủ công:

```sql
INSERT INTO "user_roles" ("userId", "roleId")
SELECT u."id", r."id"
FROM "users" u
CROSS JOIN "roles" r
WHERE u."email" = 'trusted-admin@example.com'
  AND r."name" = 'system-admin'
ON CONFLICT DO NOTHING;
```

Thay địa chỉ email ví dụ bằng email của tài khoản quản trị đã xác minh. Không
công khai thao tác khởi tạo này qua API.

## API quản lý

Tất cả endpoint bên dưới đều yêu cầu phiên đăng nhập hợp lệ và quyền tương ứng:

| Phương thức   | Đường dẫn                                      | Quyền                |
| ------------- | ---------------------------------------------- | -------------------- |
| GET           | `/admin/rbac/roles`                            | `roles/read`         |
| POST          | `/admin/rbac/roles`                            | `roles/create`       |
| PATCH         | `/admin/rbac/roles/:roleId`                    | `roles/update`       |
| DELETE        | `/admin/rbac/roles/:roleId`                    | `roles/delete`       |
| GET           | `/admin/rbac/permissions`                      | `permissions/read`   |
| POST          | `/admin/rbac/permissions`                      | `permissions/manage` |
| PATCH, DELETE | `/admin/rbac/permissions/:permissionId`        | `permissions/manage` |
| GET           | `/admin/rbac/users?search=...&page=1&limit=10` | `users/read`         |
| PUT           | `/admin/rbac/users/:userId/roles`              | `users/assign_roles` |

Ba endpoint GET danh sách roles, permissions và users đều hỗ trợ `page` và
`limit`. `page` mặc định là `1`, `limit` mặc định là `10` và được giới hạn tối
đa ở `100`. Phần `data` của response có dạng `{ items, meta }`, trong đó
`meta` gồm `page`, `total`, `perPage`, `totalPages`, `hasNextPage` và
`hasPreviousPage`.
Endpoint users vẫn hỗ trợ lọc theo `search`.

Vai trò `admin` có thể quản lý các vai trò nghiệp vụ và gán vai trò cho người
dùng. Vai trò `system-admin` có quyền `*/*`, được phép sửa vai trò hệ thống và
cần thiết khi muốn cấp quyền vượt quá quyền hiện có của người thực hiện. API
ngăn quản trị viên không phải `system-admin` cấp quyền mà họ không có, sửa vai
trò hệ thống hoặc thay đổi vai trò của người dùng đang có quyền cao hơn họ.
Không thể xóa các vai trò hệ thống, sửa vai trò `system-admin` hoặc gỡ quyền
`system-admin` cuối cùng khỏi hệ thống.

Quyền `*/*` được dành riêng cho vai trò hệ thống `system-admin`; kể cả
`system-admin` cũng không thể gán quyền này cho vai trò tuỳ chỉnh.

## Mở rộng roles và permissions

Roles và permissions được lưu trong database. Có thể tạo role mới và tạo
permission mới theo cặp `resource/action`, sau đó gán permission cho role và
gán role cho người dùng mà không cần sửa code RBAC. Backend đọc các quyền đã
gán từ database; giao diện quản trị cũng tải danh mục permissions từ API.

Tuy nhiên, tạo permission không tự động bảo vệ một API hoặc chức năng mới.
Muốn áp dụng permission cho endpoint, cần cấu hình endpoint đó yêu cầu quyền
tương ứng bằng `@RequirePermission('resource', 'action')`. Nếu giao diện cần
ẩn/hiện thao tác theo quyền này, cần bổ sung kiểm tra permission tương ứng ở
frontend. Role và permission mới chỉ có tác dụng với những endpoint/chức năng
đã được cấu hình kiểm tra quyền.

Hiện tại, RBAC chỉ được áp dụng cho các endpoint quản lý nêu trên. Quyền truy
cập các endpoint API hiện có vẫn giữ nguyên cho đến khi chúng được cấu hình
yêu cầu quyền cụ thể.
