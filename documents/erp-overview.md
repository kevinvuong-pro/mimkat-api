# Mimkat Auto ERP — Tài liệu hệ thống (Thực tế triển khai)

## 1. Tổng quan
Hệ thống Quản lý Đại lý Ô tô (DMS/ERP) xây dựng trên nền tảng **Mimkat** (giữ nguyên Auth, RBAC, Audit Log, Realtime Chat, Push Notifications, Storage).
- **Mô hình:** 1 showroom, nhiều phòng ban, nhiều kho (Showroom, Bãi xe, Phụ tùng).
- **Ngôn ngữ & Tiền tệ:** Tiếng Việt (`vi` khóa cứng) & Việt Nam Đồng (`VND`, lưu `Decimal(18, 2)`).
- **Backend:** NestJS 11, PostgreSQL + Prisma 7 (`@prisma/adapter-pg`), Redis/BullMQ, `exceljs` (xuất `.xlsx`).
- **Frontend:** Next.js 16 (App Router), React 19, Tailwind CSS v4, Radix UI, TanStack Query v5, Zustand v5.

## 2. Lịch sử migrations ERP
1. `20270101145147_add_erp_foundation` — Tổ chức, Cấu hình duyệt, Danh mục xe, Khách hàng, Nhà cung cấp, Kho bãi.
2. `20270101145845_add_erp_core_operations` — CRM (`Lead`, `CustomerInteraction`, `TestDrive`), Kho xe (`VehicleUnit`, `VehicleInventoryTransaction`, `VehicleTransfer`), Mua hàng (`PurchaseOrder`, `PurchaseOrderItem`), Bán hàng (`SalesQuotation`, `SalesOrder`).
3. `20270101150400_add_erp_aftersales` — Phụ tùng (`PartCategory`, `SparePart`, `SparePartStock`, `PartInventoryTransaction`), Dịch vụ hậu mãi (`ServiceAppointment`, `RepairOrder`, `RepairOrderItem`).
4. `20270101150616_add_erp_finance` — Tài chính (`FinancialTransaction`).

## 3. Hướng dẫn chạy Seed Data (Idempotent)
```bash
cd mimkat-api
npm run prisma:seed               # Tài khoản, role mẫu, chat, notifications
npx tsx prisma/seed-erp.ts        # Phase 2: RBAC ERP, phòng ban, catalog 7 hãng xe, KH, NCC, kho
npx tsx prisma/seed-erp-phase3.ts # Phase 3: Xe vật lý (VIN), leads, PO, báo giá, đơn hàng
npx tsx prisma/seed-erp-phase4.ts # Phase 4: Phụ tùng, tồn kho đầu kỳ, lịch hẹn, lệnh sửa chữa RO
npx tsx prisma/seed-erp-phase5.ts # Phase 5: Phiếu thu/chi mẫu
```
Tài khoản mẫu mặc định dùng mật khẩu `Password123!` (xem `prisma/seed.ts`).

## 4. API Modules & Quyền (`@RequirePermission`)
| Module | Prefix | Quyền |
| --- | --- | --- |
| Tổ chức & Cấu hình | `/erp/org` | `erp_org/read`, `erp_org/manage` |
| Danh mục xe | `/erp/catalog` | `erp_catalog/read`, `erp_catalog/manage` |
| Khách hàng | `/erp/customers` | `erp_customers/read`, `create`, `update` |
| Nhà cung cấp | `/erp/suppliers` | `erp_suppliers/read`, `manage` |
| Kho bãi | `/erp/warehouses` | `erp_warehouses/read`, `manage` |
| CRM & Lái thử | `/erp/crm` | `erp_crm/read`, `manage` |
| Kho xe (VIN) | `/erp/inventory` | `erp_inventory/read`, `manage`, `approve` |
| Mua hàng (PO) | `/erp/procurement` | `erp_procurement/read`, `manage`, `approve` |
| Bán hàng | `/erp/sales` | `erp_sales/read`, `manage`, `approve` |
| Phụ tùng | `/erp/parts` | `erp_parts/read`, `manage` |
| Dịch vụ (RO) | `/erp/service` | `erp_service/read`, `manage` |
| Tài chính | `/erp/finance` | `erp_finance/read`, `manage` |
| Dashboard & Báo cáo | `/erp/reports` | `erp_reports/read` (hỗ trợ `?format=xlsx|csv`) |

## 5. Quy tắc nghiệp vụ cốt lõi đã kiểm thử (Unit Tests)
- `src/erp/crm/crm.service.spec.ts` — chặn nhảy trạng thái Lead, bắt buộc `lostReason`.
- `src/erp/inventory/inventory.service.spec.ts` — chống trùng VIN, chặn điều chuyển cùng kho, chặn sửa xe `DELIVERED`.
- `src/erp/sales/sales.service.spec.ts` — tự động kích hoạt duyệt chiết khấu theo `ApprovalRule`, chống giữ xe không `IN_STOCK` (`Serializable` transaction), hoàn kho khi hủy đơn.
- `src/erp/parts/parts.service.spec.ts` — chống âm kho khi xuất phụ tùng.
- `src/erp/service/service.service.spec.ts` — chặn nhảy trạng thái RO không hợp lệ.
- `src/erp/finance/finance.service.spec.ts` — chặn thu vượt công nợ còn lại, tự chuyển `PAID` khi dư nợ về `0`.

## 6. Kiểm thử
```bash
# Backend
cd mimkat-api && npm run build && npm test

# Frontend
cd mimkat-admin && npx tsc --noEmit && npm test
```

## 7. Hạn chế hiện tại
- Chưa tách biểu đồ trực quan (chart library) trên trang Dashboard; hiện hiển thị KPI cards số liệu thực từ DB.
- Một số thao tác CRUD nâng cao trên UI (ví dụ modal tạo mới PO, tạo báo giá kèm phụ kiện, form nhập/xuất phụ tùng trực tiếp) đã sẵn sàng ở API backend và có thể mở rộng thêm modal ở frontend.
- `next build` (Turbopack) cần chạy ngoài sandbox có kết nối Google Fonts và loopback TCP.
- Chưa cache Redis cho `RbacService.getPermissions`.
