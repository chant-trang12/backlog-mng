import { describe, expect, it } from "vitest";
import { compareCbnvByMaNhanVien } from "../src/services/summaryPlan.service.js";

describe("KQ xếp loại CBNV: sắp xếp theo Mã nhân viên", () => {
  it("sắp theo Mã nhân viên từ nhỏ đến lớn và đẩy dòng trống xuống cuối", () => {
    const rows = [
      { ma_nhan_vien: null, to_nhom: "BSS", ho_va_ten: "Trần Văn B" },
      { ma_nhan_vien: "100", to_nhom: "BSS", ho_va_ten: "Nguyễn Văn A" },
      { ma_nhan_vien: "005", to_nhom: "BSS", ho_va_ten: "Lê Văn C" },
      { ma_nhan_vien: "", to_nhom: "BSS", ho_va_ten: "Hoàng Minh Đức" },
      { ma_nhan_vien: "20", to_nhom: "BSS", ho_va_ten: "Phạm Văn D" },
      { ma_nhan_vien: "NV10", to_nhom: "BSS", ho_va_ten: "Vũ Văn F" },
      { ma_nhan_vien: "NV2", to_nhom: "BSS", ho_va_ten: "Đỗ Văn E" },
    ];

    const sorted = [...rows].sort(compareCbnvByMaNhanVien);
    expect(sorted.map((r) => [r.ma_nhan_vien ?? "", r.ho_va_ten])).toEqual([
      ["005", "Lê Văn C"],
      ["20", "Phạm Văn D"],
      ["100", "Nguyễn Văn A"],
      ["NV2", "Đỗ Văn E"],
      ["NV10", "Vũ Văn F"],
      ["", "Hoàng Minh Đức"],
      ["", "Trần Văn B"],
    ]);
  });
});
