// Khởi tạo schema DB — mỗi lần khởi động app (không dùng hệ migration file
// riêng của Knex, để không cần thêm bước deploy tách biệt: git push xong,
// restart server là schema tự đồng bộ). Idempotent theo hasTable/hasColumn
// — bảng/cột đã có thì bỏ qua, chỉ tạo mới/thêm cột còn thiếu.
//
// File này chỉ còn là orchestrator gọi các hàm migrate theo ĐÚNG THỨ TỰ phụ
// thuộc (VD: departments phải tạo trước khi thêm cột teams.department_id).
// Từng nhóm bảng đã tách sang src/db/migrations/*.ts theo domain, xem ở đó
// để biết chi tiết từng bảng — file này chỉ còn phần "gọi theo thứ tự".
export { db } from "./connection.js";
import { migrateCatalogTables, seedCatalogData } from "./migrations/catalogs.js";
import { migrateDepartments, migrateSoftDeleteDepartments } from "./migrations/departments.js";
import {
  migrateCoreTables,
  migrateCskhTables,
  migrateTeamRecordTables,
  migrateDanhGiaGhiChu,
  migrateSoftDeleteCore,
  migrateSoftDeleteCskh,
  migrateSoftDeleteTeamRecords,
} from "./migrations/core.js";
import { migrateRoadmapTables } from "./migrations/roadmap.js";
import { migrateHeThongSystemColumns } from "./migrations/heThongSystems.js";
import { migrateSystemFeatureTables } from "./migrations/systemFeatures.js";
import { migrateScoringTables } from "./migrations/scoring.js";
import {
  migrateTaskDauMoiPhoiHop,
  migrateTaskGradingExtras,
  migrateTaskMembersTables,
  migrateTaskMovedToTaskId,
  migrateTaskThayTheTaskId,
  migrateTaskThayChoTaskId,
  migrateTaskHoanThanhAt,
  migrateTaskTienDoHistory,
  migrateSoftDeleteTaskMembers,
} from "./migrations/tasks.js";
import {
  migrateMembersGhiChu,
  migrateMembersHaKi,
  migrateMembersTangKi,
  migrateMembersKiLyDo,
  migrateUsersDepartment,
  migrateUsersMaNhanVien,
  migrateUsersTable,
  migrateSoftDeleteUsers,
} from "./migrations/users.js";
import { migrateFeatureRequestTables } from "./migrations/featureRequests.js";
import { migrateDigitalFeatureTables } from "./migrations/digitalFeatures.js";
import { migrateDigitalFeatureScreenTables } from "./migrations/digitalFeatureScreens.js";
import { migrateDigitalFeatureMasterDataTables } from "./migrations/digitalFeatureMasterData.js";
import { migrateDigitalFeatureDataObjectTables } from "./migrations/digitalFeatureDataObjects.js";
import { migrateDigitalFeatureIntegrationTables } from "./migrations/digitalFeatureIntegrations.js";
import { migrateActionLogsTable } from "./migrations/actionLogs.js";
import { migrateTaskItemsTables } from "./migrations/taskItems.js";
import { migrateGradeDeductionsTable } from "./migrations/gradeDeductions.js";
import { migrateCbnvXepLoaiTable } from "./migrations/summaryPlan.js";
import { migrateGnvTables } from "./migrations/gnv.js";
import { migrateOvertimeTable } from "./migrations/overtime.js";
import { migrateReportPptxTables } from "./migrations/reportPptx.js";
import { migrateOvertimeSummaryTable } from "./migrations/overtimeSummary.js";
import { migrateWeeklyReportTables } from "./migrations/weeklyReport.js";
import { migrateRolePermissions } from "./migrations/rolePermissions.js";
import { migrateMenuVisibility } from "./migrations/menuVisibility.js";
import { scrubLegacyHtmlChars } from "./migrations/xssScrub.js";
import { migrateSessionsTable } from "./migrations/sessions.js";

let initPromise: Promise<void> | null = null;

export async function initDatabase(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    // 1-4: periods / teams / members / tasks.
    await migrateCoreTables();
    // 5-7: incidents / tickets / creation_rates (CSKH).
    await migrateCskhTables();
    // 8-13: compliance / training / attendance / noiquy / support / danh_gia.
    await migrateTeamRecordTables();
    // danh_gia_records.ghi_chu (cột "Ghi chú" ở tab Đánh giá).
    await migrateDanhGiaGhiChu();
    // 14-18: tieu_chi_configs / tieu_chi_diem_chuan / ranking_rows-columns-cells.
    await migrateScoringTables();
    // 19-22: tags / phan_loai_options / nhom_options / chuc_vu_options (schema).
    await migrateCatalogTables();
    // 23: departments + mọi cột/backfill phụ thuộc ở teams/tasks/tieu_chi_configs
    // — phải chạy sau migrateCoreTables + migrateScoringTables ở trên.
    await migrateDepartments();
    // tasks.cpo_graded_at / prev_* / grading_history.
    await migrateTaskGradingExtras();
    // tasks.dau_moi_phoi_hop (cột "Đầu mối phối hợp" ở Backlog).
    await migrateTaskDauMoiPhoiHop();
    // tasks.tien_do_history (lịch sử cột "Tiến độ" qua các tháng).
    await migrateTaskTienDoHistory();
    // tasks.moved_to_task_id (biết đúng bản sao "Chuyển sang tháng sau" còn
    // tồn tại hay không, để cho chuyển lại khi bản sao đã bị xóa).
    await migrateTaskMovedToTaskId();
    // tasks.thay_the_task_id (task thay thế khi hủy sớm — xem phạt điểm khi hủy).
    await migrateTaskThayTheTaskId();
    // tasks.thay_cho_task_id (chiều ngược lại — task thay thế trỏ về task gốc đã hủy).
    await migrateTaskThayChoTaskId();
    // tasks.hoan_thanh_at (thời điểm chuyển sang Hoàn thành — Báo cáo thống kê Nhiệm vụ: đúng hạn/trễ hạn).
    await migrateTaskHoanThanhAt();
    // 24-28: he_thong_options / muc_tieu_options / roadmap_items / roadmap_details
    // / roadmap_items.synced_task_id — cần bảng departments + tasks đã có ở trên.
    await migrateRoadmapTables();
    await migrateHeThongSystemColumns();
    // 29-30: task_members + phan_loai_nhan_su_options.
    await migrateTaskMembersTables();
    // 31-32: task_items + task_item_members ("Việc" con trong 1 Nhiệm vụ).
    await migrateTaskItemsTables();
    // grade_deductions — "Trừ điểm cá nhân" ở popup Chấm điểm, trừ vào
    // "Điểm cá nhân (Mặc định)" (riêng biệt với tru_diem_so_diem của
    // task_members, trừ vào "Điểm cá nhân (Tính theo task)").
    await migrateGradeDeductionsTable();
    // Seed dữ liệu cho catalogs (19-22) — chạy sau vì nhom_options backfill
    // từ dữ liệu tieu_chi_configs sẵn có.
    await seedCatalogData();
    // Quản lý User + Phân quyền.
    await migrateUsersTable();
    // users.department_id (Quy tắc 9.2) — cần bảng departments (migrateDepartments,
    // bước 23 ở trên) đã tồn tại sẵn.
    await migrateUsersDepartment();
    await migrateUsersMaNhanVien();
    // members.ha_ki (nút "Hạ KI").
    await migrateMembersHaKi();
    // members.tang_ki (nút "Tăng KI" — đối nghịch với Hạ KI).
    await migrateMembersTangKi();
    // members.ki_ly_do (lý do Hạ KI/Tăng KI gần nhất).
    await migrateMembersKiLyDo();
    // members.ghi_chu (Ghi chú tự do ở tab Nhân sự).
    await migrateMembersGhiChu();
    // cbnv_xep_loai_records (trang "Kế hoạch tổng hợp" > tab "KQ xếp loại
    // CBNV") — cần periods/departments/members đã tồn tại sẵn (các bước trên).
    await migrateCbnvXepLoaiTable();
    // gnv_groups + gnv_items (tab "GNV") — cần periods/departments/tasks.
    await migrateGnvTables();
    // overtime_records (tab "Làm thêm giờ") — cần periods/departments.
    await migrateOvertimeTable();
    // report_* (tab "Báo cáo PowerPoint") — cần departments.
    await migrateReportPptxTables();
    // overtime_summary_records (tab "Tổng hợp làm thêm giờ") — cần periods/departments.
    await migrateOvertimeSummaryTable();
    // weekly_reports + weekly_report_rows (tab "BC tuần") — cần departments.
    await migrateWeeklyReportTables();
    // feature_requests + loai_yeu_cau_options (module "Yêu cầu tính năng")
    // — cần bảng departments đã có ở migrateDepartments() (bước 23 ở trên).
    await migrateFeatureRequestTables();
    await migrateSystemFeatureTables();
    // action_logs (Nhật ký hoạt động) — cần bảng users (migrateUsersTable)
    // + departments (migrateDepartments, bước 23 ở trên) đã tồn tại sẵn.
    await migrateActionLogsTable();
    // digital_features (module "Quản lý tính năng số hoá") — bảng độc lập,
    // không FK bảng khác; phần sửa nhãn log cũ phải chạy SAU khi action_logs
    // đã tồn tại (xem migrateDigitalFeatureTables).
    await migrateDigitalFeatureTables();
    await migrateDigitalFeatureScreenTables();
    await migrateDigitalFeatureMasterDataTables();
    await migrateDigitalFeatureDataObjectTables();
    await migrateDigitalFeatureIntegrationTables();

    // Xóa mềm (is_deleted/deleted_at) cho dữ liệu nghiệp vụ chính — gắn cờ
    // thay vì DELETE thật để không mất dữ liệu khi có sự cố (vẫn backup/
    // khôi phục được). KHÔNG áp dụng cho bảng danh mục/cấu hình (tags,
    // phân loại, hệ thống, mục tiêu, tiêu chí, ranking...). Chạy sau cùng,
    // chỉ cần đúng các bảng liên quan đã tồn tại (đã tạo ở các bước trên).
    await migrateSoftDeleteCore(); // periods / teams / members / tasks
    await migrateSoftDeleteCskh(); // incidents / tickets / creation_rates
    await migrateSoftDeleteTeamRecords(); // compliance/training/attendance/noiquy/support/danh_gia
    await migrateSoftDeleteDepartments();
    await migrateSoftDeleteTaskMembers();
    await migrateSoftDeleteUsers();
    // roadmap_items/roadmap_details và feature_requests tự thêm is_deleted
    // ngay trong migrateRoadmapTables()/migrateFeatureRequestTables() ở
    // trên (không có UNIQUE riêng nên không cần tách hàm riêng).

    // ATTT (Stored XSS): làm sạch dữ liệu CŨ chứa ký tự tạo thẻ HTML — chạy
    // sau cùng khi toàn bộ bảng/cột đã sẵn sàng (idempotent, xem xssScrub.ts).
    await scrubLegacyHtmlChars();

    // Màn "Phân quyền" (Cấu hình) — seed ma trận quyền mặc định khớp đúng
    // hành vi hardcode trước đây, requireWrite đọc bảng này từ giờ.
    await migrateRolePermissions();
    // "Phân quyền theo phòng ban" (ẩn/hiện menu trái theo phòng ban) — cần
    // bảng departments đã có sẵn (migrateDepartments ở trên).
    await migrateMenuVisibility();
    // sessions — phiên đăng nhập (express-session), bảng độc lập.
    await migrateSessionsTable();
  })();

  return initPromise;
}

// Khởi tạo schema khi module được import
await initDatabase();
