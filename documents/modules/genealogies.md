# Kiến trúc hệ thống Quản lý Gia phả

Tài liệu này mô tả đúng kiến trúc, database schema, phân quyền, API và quy trình đã được triển khai trên `mimkat-api` (NestJS + Prisma + PostgreSQL) và `mimkat-admin` (Next.js + React Flow).

## 1. Phân tách 3 khái niệm cốt lõi

1. **User (`users`)**: Tài khoản đăng nhập toàn hệ thống.
2. **Genealogy (`genealogies`)**: Mỗi gia phả luôn ở chế độ riêng tư (`isDiscoverable` chỉ quyết định có hiển thị thông tin giới thiệu tối thiểu trong danh mục khám phá để xin gia nhập hay không).
3. **GenealogyPerson (`genealogy_persons`)**: Hồ sơ từng thành viên **độc lập theo từng gia phả**. Liên kết với tài khoản qua bảng riêng `person_account_associations` (một tài khoản có thể tham gia nhiều gia phả và liên kết với các Person khác nhau ở từng gia phả).

## 2. ERD

```mermaid
erDiagram
    User ||--o{ GenealogyMembership : "has"
    User ||--o{ PersonAccountAssociation : "linked to"
    User ||--o{ ChangeProposal : "submits"
    User ||--o{ AuditLog : "performs"

    Genealogy ||--o{ GenealogyMembership : "contains"
    Genealogy ||--o{ GenealogyPerson : "owns"
    Genealogy ||--o{ ParentChildRelationship : "scopes"
    Genealogy ||--o{ MarriageRelationship : "scopes"
    Genealogy ||--o{ ChangeProposal : "receives"
    Genealogy ||--o{ Milestone : "has"
    Genealogy ||--o{ DocumentCategory : "has"
    Genealogy ||--o{ Document : "stores"

    GenealogyPerson ||--o| PersonAccountAssociation : "optional link"
    GenealogyPerson ||--o{ ParentChildRelationship : "parent/child"
    GenealogyPerson ||--o{ MarriageRelationship : "person/spouse"
    GenealogyPerson ||--o{ Milestone : "related to"

    DocumentCategory ||--o{ Document : "groups"
    ChangeProposal ||--o{ ApprovalHistory : "logs"
```

## 3. Ma trận phân quyền 2 lớp

### Lớp 1: System Role (`roles` / `permissions`)

- `system-admin`: `*/*` (quản lý users, roles, permissions, `GET /admin/audit-logs`). **KHÔNG** mặc định có quyền vào bất kỳ gia phả nào.
- `admin`: `genealogies/create`, `notifications/*`, `chat/*`. **Đã thu hồi** toàn bộ quyền RBAC hệ thống (`roles/*`, `permissions/*`, `users/*`).
- `user`: mặc định khi đăng ký mới (`notifications/read`, `notifications/manage_devices`, `chat/read`, `chat/send`).

### Lớp 2: Resource-level (`genealogy_memberships`)

Mọi endpoint dưới `/genealogies/:genealogyId/...` đều xác thực qua `GenealogyAuthService`:

- `OWNER` (APPROVED): toàn quyền quản lý gia phả, quản lý Admin khác, chuyển quyền sở hữu (có xác nhận), xóa gia phả.
- `ADMIN` (APPROVED): CRUD Person & quan hệ, duyệt/từ chối yêu cầu tham gia, duyệt/từ chối đề xuất (không được tự duyệt đề xuất của mình), quản lý dấu mốc & tài liệu.
- `MEMBER` (APPROVED): xem cây gia phả, dấu mốc, tài liệu `ALL_MEMBERS`; gửi đề xuất chỉnh sửa & hủy đề xuất đang chờ của chính mình.

## 4. Toàn vẹn dữ liệu & ràng buộc DB

- **Composite FK `[genealogyId, id]`** trên `parent_child_relationships`, `marriage_relationships`, `person_account_associations`, `milestones`, `documents` (`documents_genealogyId_categoryId_fkey`, `documents_genealogyId_milestoneId_fkey` với `ON DELETE RESTRICT`) để DB đảm bảo không bao giờ tạo quan hệ xuyên gia phả.
- **Partial Unique Indexes**:
  - `parent_child_relationships_active_pair_key`: chặn trùng cạnh cha-con đang hoạt động (`deletedAt IS NULL`).
  - `marriage_relationships_active_pair_key`: chặn trùng hôn nhân `CURRENT` đang hoạt động giữa cùng một cặp.
- **CHECK constraints** (trong migration `20261228172837_add_genealogy_domain`):
  - `chk_parent_child_not_self`: chặn tự làm cha/mẹ của chính mình.
  - `chk_marriage_not_self`: chặn tự kết hôn với chính mình.
  - Kiểm tra biên `year` (1–9999), `month` (1–12), `day` (1–31) cho ngày sinh/mất/kết hôn/dấu mốc.
- **Cycle detection & concurrency locking**: BFS trong `PersonsService.wouldCreateCycle` bên trong `$transaction` có khóa hàng `FOR UPDATE` theo `genealogyId` cho cả thao tác quan hệ cha-con và hôn nhân (chặn trùng `CURRENT` marriage và vòng lặp tổ tiên khi có request đồng thời).
- **Early proposal validation**: `ProposalsService.submit` và `proposal-payload.validator.ts` kiểm tra sớm cả ngày Dương lịch/Âm lịch, thứ tự thời gian, trùng quan hệ cha-con, tối đa 2 cha/mẹ ruột, vòng lặp tổ tiên và trùng hôn nhân `CURRENT` trước khi tạo đề xuất `PENDING`.
- **Optimistic locking & CAS**: trường `version` trên `Genealogy`, `GenealogyMembership`, `GenealogyPerson`, `MarriageRelationship`, `ChangeProposal` chống ghi đè âm thầm và chống 2 Admin xử lý đồng thời.
- **Partial dates (Dương lịch & Âm lịch)**: hỗ trợ cả ngày Dương lịch (`birthYear/Month/Day`, `deathYear/Month/Day`) và Âm lịch (`birthLunarYear/Month/Day`, `deathLunarYear/Month/Day`) với độ chính xác `UNKNOWN|YEAR|MONTH|DAY`. Tuổi được tính động tại `src/common/utils/partial-date.util.ts`.
- **Soft delete**: `deletedAt` trên `Genealogy`, `GenealogyPerson`, `ParentChildRelationship`, `MarriageRelationship`, `Milestone`, `DocumentCategory`, `Document`. Xóa `Person` gỡ `PersonAccountAssociation` và **KHÔNG** xóa `User`. Các truy vấn `relatedPersons` trong `milestones` và `documents` tự động lọc `person.deletedAt IS NULL`.
- **Lineage highlight**: `GET /genealogies/:id/persons/:pId/lineage` được kết nối trực tiếp với `PersonDetailSheet` ("Tô sáng trực hệ") để tô sáng tổ tiên (vàng) và hậu duệ (xanh lá) trên sơ đồ cây.

## 5. Lưu trữ ảnh & tài liệu

- Không lưu file trên local disk. Sử dụng `STORAGE_PROVIDER` hiện tại (`s3` mặc định hoặc `cloudinary`).
- **Tài liệu riêng tư**: upload kèm kiểm tra magic bytes, lưu private (`type: 'authenticated'` trên Cloudinary) và tải xuống qua `GET /genealogies/:genealogyId/documents/:documentId/download` (kiểm tra membership, `accessLevel`, header `Content-Security-Policy: sandbox` và rate-limit), không để lộ `storageKey`.
- **Ảnh biểu trưng gia phả & chân dung thành viên**: nén/chuyển đổi WebP qua `ImageProcessingService` (tối đa 5MB, chỉ nhận `jpeg/png/webp/gif`), lưu `visibility: 'public'` và trả về URL chuẩn qua `resolveAvatarFromConfig`.

## 6. Migration & Seed

```bash
# Kiểm tra và chạy migration
cd mimkat-api
npx prisma migrate status
npx prisma migrate deploy   # production / CI
npx prisma generate

# Seed dữ liệu mẫu (trên DB sạch)
npx prisma db seed
```

Tài khoản mẫu (mật khẩu mặc định: `Password123!`, riêng `primary` dùng hash sẵn trong `seed.ts`):

- `kevinvuong.work@gmail.com` (`system-admin`, không thuộc gia phả nào mặc định)
- `hey.tacuong@gmail.com` (`admin`, OWNER gia phả họ Nguyễn Đức, MEMBER gia phả họ Trần Minh)
- `tacuong.vuong@gmail.com` (`user`, MEMBER cả hai gia phả với 2 `GenealogyPerson` độc lập)

## 7. API Endpoints chính

- `GET/POST /genealogies`, `GET /genealogies/discover`, `GET /genealogies/my-requests`
- `GET/PATCH/DELETE /genealogies/:id`, `PUT /genealogies/:id/avatar`, `POST /genealogies/:id/transfer-ownership`
- `POST /genealogies/:id/join-requests`, `DELETE /genealogies/:id/join-requests/me`
- `GET /genealogies/:id/members`, `DELETE /genealogies/:id/members/me`, `POST /genealogies/:id/members/:mId/review`, `PUT /genealogies/:id/members/:mId/role`, `DELETE /genealogies/:id/members/:mId`
- `GET /genealogies/:id/graph`, `GET /genealogies/:id/persons/:pId/lineage`
- `GET/POST /genealogies/:id/persons`, `POST /genealogies/:id/persons/avatar-upload`, `GET/PATCH/DELETE /genealogies/:id/persons/:pId`, `PUT /genealogies/:id/persons/:pId/avatar`, `PUT/DELETE /genealogies/:id/persons/:pId/account-link`
- `POST /genealogies/:id/relationships/parent-child`, `DELETE /genealogies/:id/relationships/parent-child/:rId`
- `POST /genealogies/:id/marriages`, `PATCH/DELETE /genealogies/:id/marriages/:mId`
- `GET/POST /genealogies/:id/proposals`, `GET/DELETE /genealogies/:id/proposals/:pId`, `POST /genealogies/:id/proposals/:pId/review`
- `GET/POST /genealogies/:id/milestones`, `PATCH/DELETE /genealogies/:id/milestones/:mId`
- `GET/POST /genealogies/:id/document-categories`, `PATCH/DELETE /genealogies/:id/document-categories/:cId`
- `GET/POST /genealogies/:id/documents`, `PATCH/DELETE /genealogies/:id/documents/:dId`, `GET /genealogies/:id/documents/:dId/download`
- `GET /genealogies/:id/audit-logs` (API nội bộ backend), `GET /admin/audit-logs` (giao diện `/system-audit` cho `system-admin`)
