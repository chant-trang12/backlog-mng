import { describe, expect, it } from "vitest";
import { buildStats, groupDefsFrom, groupsOf, statusOf, type StatsTask } from "../src/services/taskStats.service.js";

// Báo cáo - Thống kê > Nhiệm vụ: nhóm Tính chất, khử trùng lặp nhiệm vụ tồn khi gộp quý, tỷ trọng / tỷ lệ.
const t = (o: Partial<StatsTask>): StatsTask => ({
  id: 1, year: 2026, month: 11, team: "BSS", nhiem_vu: "x", tinh_chat: null, tag: null, trang_thai: "Chưa thực hiện",
  deadline: null, hoan_thanh_at: null, cpo_danh_gia: null, moved_to_task_id: null, ...o,
});

describe("Thống kê nhiệm vụ", () => {
  it("nhóm theo Tính chất: 1 task nhiều nhãn thuộc nhiều nhóm; nhãn cũ quy về Kế hoạch / Phát sinh", () => {
    expect(groupsOf("NVKH, NVPS, NVTT, NV được giao từ BGĐ")).toEqual(["kh", "ps", "tt", "bgd"]);
    expect(groupsOf("Thường xuyên, Nhiệm vụ tồn")).toEqual(["kh"]);
    expect(groupsOf("Đột xuất")).toEqual(["ps"]);
    expect(groupsOf("NVTT")).toEqual(["tt"]);
    expect(groupsOf("NV cải tiến", groupDefsFrom([{ id: 9, ten_phan_loai: "NV cải tiến" }]))).toEqual(["c9"]);
    expect(groupsOf(null)).toEqual(["khac"]);
    expect(statusOf("Huỷ")).toBe("huy");
  });

  it("quý: task chuyển sang tháng sau chỉ đếm 1 lần (lấy bản mới nhất); tháng: giữ như Backlog", () => {
    const rows = [
      t({ id: 1, month: 11, tinh_chat: "NVKH", moved_to_task_id: 2 }),
      t({ id: 2, month: 12, tinh_chat: "NVKH, Nhiệm vụ tồn", trang_thai: "Hoàn thành", deadline: "2026-12-10", hoan_thanh_at: "2026-12-09 10:00:00" }),
      t({ id: 3, month: 12, tinh_chat: "NVPS", trang_thai: "Hủy" }),
      t({ id: 4, month: 12, tinh_chat: "NVPS", deadline: "2026-12-01" }),
    ];
    const today = new Date(2026, 11, 29);
    const q = buildStats(rows, "quarter", 2026, 4, today);
    expect(q.summary.total).toBe(3);
    expect(q.summary.ps).toBe(2);
    expect(q.summary.ty_trong_ps).toBeCloseTo(2 / 3);
    expect(q.summary.ty_le_ht).toBeCloseTo(1 / 2); // 1 hoàn thành / (3 − 1 hủy)
    expect(q.summary.dung_han).toBe(1);
    expect(q.summary.qua_han).toBe(1);
    expect(q.matrix.find((m) => m.key === "kh")!.hoan_thanh).toBe(1);
    const nov = buildStats(rows, "month", 2026, 11, today);
    expect(nov.summary.total).toBe(1);
    expect(nov.summary.khong_hoan_thanh).toBe(1); // tháng 11 đã kết thúc, task chưa xong
    expect(buildStats(rows, "month", 2026, 12, today).prev.total).toBe(1);
  });
});
