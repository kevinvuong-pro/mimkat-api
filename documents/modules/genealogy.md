# Cụm tính năng Gia Phả (Genealogy)

Tài liệu mô tả kiến trúc, mô hình dữ liệu và API hiện hành của cụm tính năng gia phả trong `mimkat-api`.

## 1. Vai trò & Phân quyền

- **Vai trò hệ thống (`roles`)**:
  - `system-admin`: chỉ quản trị nền tảng (users, roles, permissions, notifications, chat). **Không** có quyền truy cập dữ liệu gia phả.
  - `admin`: được tự động đồng bộ khi người dùng có ít nhất 1 `GenealogyMembership` ở trạng thái `APPROVED` với vai trò `ADMIN`. Có quyền `approvals/create` để vẫn gửi được đề xuất ở các gia phả khác mà họ chỉ là `MEMBER` (backend chặn tự gửi đề xuất ở gia phả chính họ đang làm `ADMIN`).
  - `user`: người dùng thông thường, gửi yêu cầu tham gia dòng họ, tra cứu gia phả được duyệt và gửi đề xuất chỉnh sửa (`approvals`).
  - Các quyền dư thừa `persons/*` đã được loại bỏ; toàn bộ thao tác thành viên gia phả dùng quyền `genealogies/*`.
- **Vai trò trong từng gia phả (`GenealogyMembership.role`)**:
  - `ADMIN`: quản lý toàn bộ dữ liệu gia phả, thành viên, phê duyệt đề xuất và nội dung (`timeline`, `events`, `albums`, `media`) trong phạm vi `genealogyId` đó.
  - `MEMBER`: xem cây gia phả, hồ sơ (áp dụng ẩn thông tin nhạy cảm với người còn sống), xem nội dung và gửi đề xuất chỉnh sửa.

## 2. Mô hình dữ liệu

Mô hình dữ liệu đã được tinh gọn để phản ánh đúng nghiệp vụ mỗi sổ gia phả độc lập:

- `Genealogy`: sổ gia phả của một dòng họ (`id`, `name`, `surname`, `originPlace`, `description`).
- `GenealogyMembership`: liên kết `User` ↔ `Genealogy` (`role`: `ADMIN | MEMBER`, `status`: `PENDING | APPROVED | REJECTED`).
- `Person`: gộp trực tiếp thông tin cá nhân và vị trí trong gia phả (`genealogyId`, `generationIndex`, `birthOrderInFamily`, `isPatrilineal`, `isPrimaryAncestor`, `privacyLevel`, ngày sinh/mất hỗ trợ `SOLAR`/`LUNAR` và độ chính xác mờ).
- `Marriage`: quan hệ hôn nhân giữa 2 `Person` trong cùng `Genealogy`.
- `ParentChildRelationship`: quan hệ cha/mẹ – con (`BIOLOGICAL_FATHER`, `BIOLOGICAL_MOTHER`, `ADOPTIVE_FATHER`, `ADOPTIVE_MOTHER`, `STEP_FATHER`, `STEP_MOTHER`, `UNKNOWN_PARENT`, `OTHER`), gắn tùy chọn với `Marriage` để tách chính xác con của từng đời vợ/chồng. `birthOrder` được đồng bộ hai chiều với `Person.birthOrderInFamily`.
- `ApprovalRequest` & `ApprovalHistory`: quy trình đề xuất chỉnh sửa của thành viên và xét duyệt bởi `ADMIN` trong đúng phạm vi `genealogyId`.
- `TimelineEvent`, `Event` (`EventParticipant`), `Album`, `Media`: biên niên sử, lịch giỗ/sự kiện (hỗ trợ Âm lịch & lặp lại hằng năm) và kho lưu trữ tư liệu có signed URL.

> **Lưu ý kiến trúc**: Các bảng `branches`, `kinship_rule_sets`, `kinship_rules`, `kinship_query_history`, `genealogy_persons`, `sibling_relationships`, `relationship_evidences` đã được loại bỏ qua migrations để tránh trùng lặp và dư thừa.

## 3. Quy tắc xây dựng cây gia phả (`TreeService`)

Endpoint: `GET /tree/genealogy/:genealogyId/traditional`

- Theo truyền thống họ nội (`TRADITIONAL`):
  - Con trai là nút mở rộng hiển thị tất cả vợ/chồng và nhóm con theo từng cuộc hôn nhân.
  - Con gái là nút lá (`isLeafInTraditionalView = true`, `children: []`), giữ nguyên `recordedChildrenCount` để hiển thị badge và xem chi tiết con cháu trong hồ sơ.
  - Không tự động đẩy con cái của cha/mẹ bị ẩn quyền riêng tư (`PRIVATE`/`ADMIN_ONLY`) lên làm root.
  - Trả về `unlinkedMembers` chứa các thành viên trong sổ nhưng chưa được nối vào `roots` (loại trừ hậu duệ ẩn sau nút lá con gái) để giao diện cảnh báo thay vì ẩn âm thầm.

## 4. API chính

- **Genealogies (`/genealogies`)**:
  - `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `DELETE /:id`
  - `GET /:id/persons`, `POST /:id/persons`, `GET /:id/persons/:personId`, `PATCH /:id/persons/:personId`, `DELETE /:id/persons/:personId`
  - `POST /:id/marriages`, `PATCH /:id/marriages/:marriageId`, `DELETE /:id/marriages/:marriageId`
  - `POST /:id/parent-child`, `PATCH /:id/parent-child/:relationshipId`, `DELETE /:id/parent-child/:relationshipId`
- **Tree (`/tree`)**:
  - `GET /genealogy/:genealogyId/traditional?rootPersonId=&maxDepth=`
- **Memberships (`/memberships`)**:
  - `GET /discover`, `POST /request`, `DELETE /:id/cancel`
  - `GET /genealogy/:genealogyId`, `POST /:id/approve`, `POST /:id/reject`, `PATCH /:id`, `DELETE /:id`
- **Approvals (`/approvals`)**:
  - `GET /` (ADMIN thấy đề xuất trong gia phả mình quản lý + đề xuất của chính mình ở gia phả khác)
  - `POST /`, `PATCH /:id`, `DELETE /:id`, `POST /:id/cancel`, `POST /:id/approve`, `POST /:id/reject`
  - Hỗ trợ xóa giá trị nullable về `null` khi duyệt `UPDATE`; `DELETE` trên `Person` chỉ soft-delete trong đúng `genealogyId` và dọn quan hệ liên quan.
- **Content (`/content`)**:
  - Timeline: `POST /timeline`, `GET /timeline/:genealogyId`, `PATCH /timeline/:id`, `DELETE /timeline/:id`
  - Events: `POST /events`, `GET /events/:genealogyId`, `PATCH /events/:id`, `DELETE /events/:id`, `POST /events/:eventId/rsvp`
  - Albums: `POST /albums`, `GET /albums/:genealogyId`, `PATCH /albums/:id`, `DELETE /albums/:id`
  - Media: `POST /media`, `POST /media/upload` (tải file ảnh/PDF/Word tối đa 20MB qua `StorageService`), `GET /media/genealogy/:genealogyId`, `PATCH /media/:id`, `DELETE /media/:id`, `POST /media/:mediaId/signed-url`, `GET /media/access/:token`
  - Kiểm tra ràng buộc `personId` và `albumId` luôn thuộc đúng `genealogyId` khi tạo/cập nhật nội dung.
