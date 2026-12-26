# Phân quyền theo vai trò (RBAC)

## 1. Tổng quan về RBAC

RBAC (Role-Based Access Control) là mô hình phân quyền dựa trên vai trò. Thay vì
gán từng quyền riêng lẻ cho từng người dùng, hệ thống gom các quyền thành những
nhóm gọi là Role, sau đó gán Role cho người dùng.

RBAC trong hệ thống được xây dựng dựa trên bốn thành phần chính:

- **User**: Người sử dụng hệ thống.
- **Permission**: Quyền thực hiện một hành động trên một tài nguyên cụ thể.
- **Role**: Một nhóm gồm nhiều Permission.
- **UserRole và RolePermission**: Hai bảng trung gian dùng để liên kết User
  với Role và Role với Permission.

Có thể hình dung mối quan hệ này như sau:

```text
                         USER
                          |
                          | N-N
                          |
                       USER_ROLE
                          |
                          |
                         ROLE
                          |
                          | N-N
                          |
                    ROLE_PERMISSION
                          |
                          |
                      PERMISSION
```

### 1.1. Permission - Quyền thực hiện hành động

Permission xác định một người dùng được phép thực hiện hành động gì trên tài
nguyên nào.

Mỗi Permission được xác định bằng cặp `resource/action`:

- `resource`: Tài nguyên cần truy cập, ví dụ `users`, `roles`, `posts`.
- `action`: Hành động được phép thực hiện, ví dụ `read`, `create`, `update`,
  `delete`.

Ví dụ:

| Resource      | Action         | Permission                     | Ý nghĩa                                  |
| ------------- | -------------- | ------------------------------ | ---------------------------------------- |
| users         | read           | `users/read`                   | Xem thông tin người dùng                 |
| users         | create         | `users/create`                 | Tạo người dùng                           |
| users         | update         | `users/update`                 | Cập nhật người dùng                      |
| users         | delete         | `users/delete`                 | Xóa người dùng                           |
| roles         | read           | `roles/read`                   | Xem danh sách vai trò                    |
| roles         | create         | `roles/create`                 | Tạo vai trò                              |
| roles         | update         | `roles/update`                 | Cập nhật vai trò                         |
| roles         | delete         | `roles/delete`                 | Xóa vai trò                              |
| posts         | read           | `posts/read`                   | Xem bài viết                             |
| posts         | create         | `posts/create`                 | Tạo bài viết                             |
| posts         | update         | `posts/update`                 | Cập nhật bài viết                        |
| posts         | delete         | `posts/delete`                 | Xóa bài viết                             |
| notifications | read           | `notifications/read`           | Xem inbox của chính mình                 |
| notifications | manage_devices | `notifications/manage_devices` | Quản lý thiết bị push của chính mình     |
| notifications | create         | `notifications/create`         | Gửi thông báo cho người dùng (admin)     |
| chat          | read           | `chat/read`                    | Xem hội thoại, tin nhắn, đánh dấu đã đọc |
| chat          | send           | `chat/send`                    | Gửi tin nhắn và tạo chat trực tiếp       |
| chat          | manage_groups  | `chat/manage_groups`           | Tạo, sửa, xóa nhóm và quản lý thành viên |

Ví dụ, Permission `users/delete` có nghĩa là người dùng sở hữu quyền này được
phép thực hiện chức năng xóa người dùng, trong phạm vi mà backend cho phép.

Lưu ý: Permission chỉ đại diện cho quyền truy cập một chức năng, không tự tạo
ra chức năng đó. Nếu backend chưa có API hoặc business logic tương ứng thì
việc tạo Permission trong database không khiến chức năng mới xuất hiện.

### 1.2. Role - Nhóm các Permission

Role là một tập hợp các Permission được gom lại theo mục đích sử dụng.

Thay vì phải gán từng Permission riêng lẻ cho từng người dùng, hệ thống chỉ
cần gán một Role chứa những Permission tương ứng.

Ví dụ, hệ thống có ba Role mặc định:

**system-admin (Quản trị viên hệ thống)**

Đây là vai trò quản trị viên nền tảng hệ thống. Vai trò này **không dùng quyền
wildcard `*/*`** và **không có quyền truy cập hoặc can thiệp vào dữ liệu gia phả**
(`genealogies`, `persons`, `relationships`, `kinship`, `approvals`, `content`).

Phạm vi của `system-admin` bao gồm:

- Quản trị phân quyền và tài khoản: `roles/*`, `permissions/*`, `users/*`
- Thông báo và tin nhắn trên hệ thống: `notifications/*`, `chat/*`
- Xem nhật ký hệ thống (phạm vi quản trị phân quyền): `audit/read`
- Đặc quyền quản trị RBAC: được phép chỉnh sửa các vai trò hệ thống khác (ngoài
  `system-admin`), tạo/sửa/xóa mọi vai trò và gán bất kỳ vai trò nào cho người
  dùng.
- Ràng buộc tách biệt danh tính: tài khoản `system-admin` **không được tham gia dòng họ (`genealogy_memberships`)** và **chỉ giữ duy nhất vai trò `system-admin`** (không gộp chung với các vai trò khác).

**Phạm vi quyền theo dòng họ / chi họ (`genealogy_memberships`)**

Ngoài RBAC động toàn cục (`roles`, `permissions`, `user_roles`, `role_permissions`), hệ thống sử dụng bảng `genealogy_memberships` để kiểm soát chặt chẽ 4 cấp quyền nghiệp vụ:

1. `system-admin` (Quản trị viên hệ thống): quản trị nền tảng (`roles/*`, `permissions/*`, `users/*`, `notifications/*`, `chat/*`, `audit/read`), **không can thiệp dữ liệu chi tiết bên trong gia phả**.
2. `genealogy-admin` (`GENEALOGY_ADMIN`): quản trị toàn bộ dữ liệu, chi họ, xét duyệt thành viên và phân quyền trong dòng họ được giao.
3. `branch-admin` (`BRANCH_ADMIN`): quản lý thành viên và dữ liệu trong phạm vi chi họ được giao.
4. `user` (`MEMBER`): tài khoản mới đăng ký mặc định có role `user`, **chưa thuộc dòng họ nào**. Chỉ sau khi gửi yêu cầu tham gia (`POST /memberships/request`) và được quản trị viên duyệt (`APPROVED`), tài khoản mới xem được cây gia phả họ nội và dữ liệu thuộc phạm vi gia tộc tương ứng.

Tài khoản `User` hoàn toàn **tách biệt với `Person`** (đã gỡ bỏ `user_persons` và `person_identity_links`). Mọi yêu cầu chỉnh sửa dữ liệu cá nhân/gia phả đi qua quy trình `approvals` để quản trị viên xét duyệt và ghi nhận vào `audit_logs`.

**admin (Quản trị viên gia phả)**

Đây là vai trò quản trị viên nghiệp vụ gia phả, được cấp các quyền để quản lý
các sổ gia phả, hồ sơ cá nhân, quan hệ huyết thống – hôn nhân, phê duyệt đề
xuất, tư liệu – sự kiện dòng họ, tin nhắn, thông báo và phân quyền thành viên.

Ví dụ:

- `users/read`
- `users/create`
- `users/update`
- `roles/read`
- `roles/create`
- `roles/update`
- `permissions/read`
- `users/assign_roles`

**user**

Đây là vai trò người dùng thông thường, chỉ được cấp các quyền cơ bản để sử
dụng hệ thống.

Ví dụ:

- `posts/read`
- `posts/create`
- `users/read`

Các Permission thực tế của từng Role được quản lý trong database và có thể
được thay đổi thông qua API quản trị RBAC.

### 1.3. User - Được gán một hoặc nhiều Role

Một người dùng có thể sở hữu một hoặc nhiều Role. Quyền thực tế của người dùng
được tổng hợp từ tất cả Permission thuộc những Role mà người đó đang sở hữu.

Ví dụ:

Người dùng A được gán hai Role:

```text
User A
  |
  |-- admin
  |
  |-- user
```

Giả sử:

- Role `admin` có các quyền `users/read`, `users/create`,
  `users/update`.
- Role `user` có các quyền `posts/read`, `posts/create`.

Khi đó, User A có tập hợp quyền:

```text
users/read
users/create
users/update
posts/read
posts/create
```

Nếu nhiều Role có cùng một Permission thì quyền đó chỉ cần được tính một lần.

Về mặt logic:

```text
Permissions(User) =
  Union(Permissions(Role 1), Permissions(Role 2), ...)
```

Nói cách khác:

- Permission xác định người dùng được phép làm gì.
- Role là tập hợp các Permission.
- User được gán Role để nhận các Permission tương ứng.

Đây chính là nguyên tắc cốt lõi của RBAC.

## 2. Cấu trúc dữ liệu RBAC

API sử dụng các model `Role`, `Permission`, `UserRole` và
`RolePermission` trong `prisma/schema.prisma`.

Các model có mối quan hệ như sau:

| Model                       | Quan hệ | Ý nghĩa                                   |
| --------------------------- | ------- | ----------------------------------------- |
| User - UserRole             | 1-N     | Một User có thể có nhiều bản ghi gán Role |
| Role - UserRole             | 1-N     | Một Role có thể được gán cho nhiều User   |
| Role - RolePermission       | 1-N     | Một Role có thể chứa nhiều Permission     |
| Permission - RolePermission | 1-N     | Một Permission có thể thuộc nhiều Role    |

Do đó:

- User và Role có quan hệ N-N thông qua `UserRole`.
- Role và Permission có quan hệ N-N thông qua `RolePermission`.

Việc sử dụng các model trung gian tường minh cho phép hệ thống quản lý thêm
thông tin liên quan đến quá trình gán quyền, chẳng hạn như người thực hiện
việc gán Role và thời điểm gán Role.

## 3. Khởi tạo

Chạy các migration Prisma `20261203000000_add_rbac`,
`20261204132103_add_push_notifications` và `20261204233400_add_realtime_chat`.
Migration RBAC tạo các vai trò mặc định `system-admin`, `admin`, `user` cùng
danh mục quyền quản trị RBAC ban đầu. Các tài khoản hiện có được gán vai trò
`user`. Tài khoản đăng ký mới bằng email hoặc Google cũng tự động nhận vai trò
`user`.

Migration `20261204132103_add_push_notifications` bổ sung các quyền
`notifications/read` và `notifications/manage_devices` cho role `user` và
`admin`, đồng thời cấp `notifications/create` cho role `admin`.

Migration `20261204233400_add_realtime_chat` (lịch sử) đã bổ sung các quyền
`chat/read`, `chat/send` cho role `user` và `admin`, đồng thời cấp
`chat/manage_groups` cho role `admin` (quyền `chat/call` trước đây đã bị gỡ bỏ
cùng tính năng video call).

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

## 4. API quản lý

Tất cả endpoint bên dưới đều yêu cầu phiên đăng nhập hợp lệ và quyền tương ứng:

| Phương thức   | Đường dẫn                                                           | Quyền                |
| ------------- | ------------------------------------------------------------------- | -------------------- |
| GET           | `/admin/rbac/roles`                                                 | `roles/read`         |
| POST          | `/admin/rbac/roles`                                                 | `roles/create`       |
| PATCH         | `/admin/rbac/roles/:roleId`                                         | `roles/update`       |
| DELETE        | `/admin/rbac/roles/:roleId`                                         | `roles/delete`       |
| GET           | `/admin/rbac/permissions`                                           | `permissions/read`   |
| POST          | `/admin/rbac/permissions`                                           | `permissions/manage` |
| PATCH, DELETE | `/admin/rbac/permissions/:permissionId`                             | `permissions/manage` |
| GET           | `/admin/rbac/users?search=...&isActive=true\|false&page=1&limit=10` | `users/read`         |
| PUT           | `/admin/rbac/users/:userId/roles`                                   | `users/assign_roles` |

Ba endpoint GET danh sách roles, permissions và users đều hỗ trợ `page` và
`limit`. `page` mặc định là `1`, `limit` mặc định là `10` và được giới hạn tối
đa ở `100`. Phần `data` của response có dạng `{ items, meta }`, trong đó
`meta` gồm `page`, `total`, `perPage`, `totalPages`, `hasNextPage` và
`hasPreviousPage`.

Endpoint users hỗ trợ lọc theo `search` và tham số tùy chọn `isActive` (`true` hoặc `false`).

### 4.1. Quy tắc phân quyền quản trị

Vai trò `admin` có thể quản lý các vai trò nghiệp vụ và gán vai trò cho người
dùng.

Vai trò `system-admin` có quyền `*/*`, được phép sửa vai trò hệ thống và cần
thiết khi muốn cấp quyền vượt quá quyền hiện có của người thực hiện.

API áp dụng các quy tắc bảo vệ sau:

- Quản trị viên không phải `system-admin` không được cấp những quyền mà chính
  họ không sở hữu.
- Quản trị viên không phải `system-admin` không được sửa vai trò hệ thống.
- Không thể đổi tên các vai trò hệ thống (`409 Conflict: System role names cannot be changed`), kể cả bởi `system-admin` (tuy nhiên `system-admin` vẫn có thể chỉnh sửa quyền và mô tả của các vai trò hệ thống khác ngoài `system-admin`).
- Quản trị viên không được thay đổi vai trò của người dùng đang có quyền cao
  hơn họ.
- Không thể xóa các vai trò hệ thống.
- Không thể sửa vai trò `system-admin`.
- Không thể gỡ quyền `system-admin` cuối cùng khỏi hệ thống.

Quyền `*/*` được dành riêng cho vai trò hệ thống `system-admin`; kể cả
`system-admin` cũng không thể gán quyền này cho vai trò tùy chỉnh.

## 5. Mở rộng roles và permissions

### 5.1. Tạo Role mới

Roles được lưu trong database nên hệ thống có thể tạo thêm Role mà không cần
sửa code RBAC.

Ví dụ, quản trị viên tạo Role:

```text
Role: CONTENT_MANAGER
```

Sau đó gán các Permission:

```text
posts/read
posts/create
posts/update
posts/delete
```

Cuối cùng, gán Role `CONTENT_MANAGER` cho một hoặc nhiều người dùng.

Những người dùng sở hữu Role này sẽ tự động nhận các Permission tương ứng.

Backend không cần định nghĩa trước tên Role `CONTENT_MANAGER`. Việc tạo Role,
gán Permission cho Role và gán Role cho User đều được quản lý thông qua
database.

### 5.2. Tạo Permission mới

Permission được xác định bằng cặp `resource/action`, do đó hệ thống có thể tạo
Permission mới trong database.

Ví dụ:

```text
products/export
```

Permission này thể hiện quyền xuất dữ liệu sản phẩm.

Tuy nhiên, cần phân biệt hai trường hợp:

**Trường hợp 1: Chức năng đã tồn tại trong backend**

Nếu backend đã có API xuất dữ liệu sản phẩm và endpoint đó đã được cấu hình
yêu cầu Permission `products/export`, quản trị viên chỉ cần tạo Permission
trong database và gán nó cho Role phù hợp.

Không cần sửa code backend.

**Trường hợp 2: Chức năng chưa tồn tại trong backend**

Nếu backend chưa có API hoặc business logic xuất dữ liệu sản phẩm thì chỉ tạo
Permission `products/export` trong database là chưa đủ.

Cần phát triển chức năng tương ứng trong backend, sau đó cấu hình endpoint yêu
cầu Permission `products/export`.

Nói cách khác:

- Role quyết định nhóm quyền của người dùng.
- Permission quyết định người dùng được phép thực hiện hành động nào.
- Backend triển khai chức năng và kiểm tra Permission trước khi cho phép thực
  hiện hành động.

Permission không tự tạo ra API hoặc chức năng mới.

### 5.3. Phân chia trách nhiệm giữa backend và database

RBAC sử dụng cơ chế phân quyền động, nhưng backend vẫn chịu trách nhiệm định
nghĩa và thực thi các chức năng của hệ thống.

Có thể phân chia trách nhiệm như sau:

**Backend Source Code**

- Định nghĩa các API và business logic.
- Xác định Permission mà từng endpoint yêu cầu.
- Kiểm tra quyền truy cập thông qua Authorization Service.
- Định nghĩa danh mục Permission hợp lệ mà hệ thống hỗ trợ.

**Database**

- Lưu trữ danh sách Role.
- Lưu trữ danh sách Permission.
- Quản lý Permission được gán cho từng Role.
- Quản lý Role được gán cho từng User.

**Admin**

- Tạo và quản lý Role.
- Gán Permission cho Role.
- Gán Role cho User.
- Điều chỉnh quyền truy cập mà không cần sửa code backend.

Vì vậy, không cần cập nhật code mỗi khi tạo Role mới hoặc thay đổi Permission
được gán cho Role.

Tuy nhiên, nếu muốn bổ sung một chức năng API mới hoặc một hành động mới mà
backend chưa hỗ trợ thì vẫn cần cập nhật code để triển khai chức năng và kiểm
tra Permission tương ứng.

### 5.4. Cấu hình Permission cho endpoint

Muốn áp dụng Permission cho endpoint, cần cấu hình endpoint đó yêu cầu quyền
tương ứng bằng:

```typescript
@RequirePermission('resource', 'action')
```

Ví dụ:

```typescript
@RequirePermission('products', 'export')
```

Khi người dùng gọi endpoint, Authorization Service sẽ kiểm tra xem người
dùng có Permission `products/export` thông qua các Role đang sở hữu hay không.

Nếu có quyền, request được tiếp tục xử lý.

Nếu không có quyền, backend từ chối request.

Nếu giao diện cần ẩn/hiện thao tác theo quyền này, cần bổ sung kiểm tra
Permission tương ứng ở frontend. Tuy nhiên, frontend chỉ hỗ trợ trải nghiệm
người dùng; backend vẫn là nơi quyết định quyền truy cập cuối cùng.

Role và Permission mới chỉ có tác dụng với những endpoint/chức năng đã được
cấu hình kiểm tra quyền.

Hiện tại, RBAC (`RbacGuard` / `@RequirePermission`) đã được áp dụng cho các
endpoint quản trị `/admin/rbac/*`, các endpoint thông báo `/notifications/*`,
`/admin/notifications`, toàn bộ module chat `/chat/*` (cả REST và Socket.IO),
và toàn bộ các module gia phả (`/genealogies/*`, `/persons/*`,
`/relationships/*`, `/tree/*`, `/kinship/*`, `/approvals/*`, `/content/*`,
`/audit-logs/*`).
Các endpoint xác thực và hồ sơ tài khoản cá nhân (`/auth/*`, `/verification/*`,
`/users/*`) vẫn sử dụng `JwtAuthGuard` hoặc `@Public()` theo phạm vi của người
dùng hiện tại.
