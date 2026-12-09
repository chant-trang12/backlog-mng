import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { exportCbnvXepLoaiToExcel } from "../src/services/export.service.js";
import {
  buildCbnvXepLoaiImportTemplate,
  TUAN_THU_DIA_DIEM_OPTIONS,
  TUAN_THU_NOI_QUY_OPTIONS,
  XEP_LOAI_KET_QUA_OPTIONS,
  XEP_LOAI_OPTIONS,
} from "../src/services/summaryPlanCbnv-import.service.js";
import type { CbnvXepLoaiRecordWithDept } from "../src/types/summaryPlan.js";

describe("KQ xếp loại CBNV: xuất Excel cho Nghỉ thai sản", () => {
  it("để trống Điểm đánh giá, Xếp loại kết quả = Không đánh giá, Tuân thủ = Tuân thủ, Xếp loại Ki = K, Mức độ hoàn thành = Hoàn thành", async () => {
    const row: CbnvXepLoaiRecordWithDept = {
      id: 1,
      period_id: 1,
      department_id: 1,
      member_id: null,
      ma_nhan_vien: "001",
      ho_va_ten: "Nguyễn Thị A",
      chuc_danh: "Chuyên viên",
      don_vi: "IDC",
      to_nhom: "BSS",
      diem_danh_gia: 3.4,
      xep_loai_ket_qua: "Đạt yêu cầu",
      tuan_thu_dia_diem: "Không tuân thủ",
      tuan_thu_noi_quy: "Không tuân thủ",
      xep_loai: "B",
      xep_loai_muc_do: "Chưa hoàn thành",
      ghi_chu_de_xuat: null,
      nghi_thai_san: true,
      khong_ki: false,
      chu_y: null,
      created_at: "",
      updated_at: "",
      department_name: "Phòng CNTT",
      period_label: "Tháng 12/2026",
    };

    const buf = await exportCbnvXepLoaiToExcel([row], "Tháng 12/2026");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet("KQ xếp loại CBNV")!;
    const dataRow = sheet.getRow(19); // dòng dữ liệu đầu tiên của mẫu Phụ lục 04A

    expect(dataRow.getCell(8).value).toBe(""); // Điểm đánh giá
    expect(dataRow.getCell(9).value).toBe("Không đánh giá"); // Xếp loại kết quả thực hiện...
    expect(dataRow.getCell(10).value).toBe("Tuân thủ"); // Tuân thủ địa điểm
    expect(dataRow.getCell(11).value).toBe("Tuân thủ"); // Tuân thủ Nội quy
    expect(dataRow.getCell(12).value).toBe("K"); // Xếp loại Ki
    expect(dataRow.getCell(13).value).toBe("Hoàn thành"); // Xếp loại mức độ hoàn thành
    expect(dataRow.getCell(14).value).toBe("Không đánh giá do nhân sự đang nghỉ thai sản"); // Ghi chú, đề xuất...
  });

  it("tự điền Ghi chú, đề xuất cho Không KI khi chưa có ghi chú", async () => {
    const row: CbnvXepLoaiRecordWithDept = {
      id: 2,
      period_id: 1,
      department_id: 1,
      member_id: null,
      ma_nhan_vien: "002",
      ho_va_ten: "Trần Văn B",
      chuc_danh: "Chuyên viên",
      don_vi: "IDC",
      to_nhom: "BSS",
      diem_danh_gia: null,
      xep_loai_ket_qua: null,
      tuan_thu_dia_diem: "Tuân thủ",
      tuan_thu_noi_quy: "Tuân thủ",
      xep_loai: "K",
      xep_loai_muc_do: "Hoàn thành",
      ghi_chu_de_xuat: null,
      nghi_thai_san: false,
      khong_ki: true,
      chu_y: null,
      created_at: "",
      updated_at: "",
      department_name: "Phòng CNTT",
      period_label: "Tháng 12/2026",
    };

    const buf = await exportCbnvXepLoaiToExcel([row], "Tháng 12/2026");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet("KQ xếp loại CBNV")!;
    const dataRow = sheet.getRow(19); // dòng dữ liệu đầu tiên của mẫu Phụ lục 04A

    expect(dataRow.getCell(8).value).toBe("");
    expect(dataRow.getCell(9).value).toBe("Không đánh giá");
    expect(dataRow.getCell(12).value).toBe("K");
    expect(dataRow.getCell(14).value).toBe("Không đánh giá do nhân sự chưa hết thời gian thử việc");
  });

  it("file xuất theo mẫu Phụ lục 04A: bảng tổng hợp, biểu đồ, và 4 cột danh sách vẫn là dropdown", async () => {
    const base = { period_id: 1, department_id: 1, member_id: null, chuc_danh: "", don_vi: "", to_nhom: "", tuan_thu_dia_diem: "Tuân thủ", tuan_thu_noi_quy: "Tuân thủ", xep_loai_muc_do: "Hoàn thành", ghi_chu_de_xuat: null, nghi_thai_san: false, khong_ki: false, chu_y: null, created_at: "", updated_at: "", department_name: "Phòng CNTT", period_label: "Tháng 11/2026" };
    const rows = [
      { ...base, id: 1, ma_nhan_vien: "1", ho_va_ten: "A", diem_danh_gia: 3.4, xep_loai_ket_qua: "Đạt yêu cầu", xep_loai: "B" },
      { ...base, id: 2, ma_nhan_vien: "2", ho_va_ten: "B", diem_danh_gia: 2.4, xep_loai_ket_qua: "Gần đạt yêu cầu", xep_loai: "D" },
    ] as CbnvXepLoaiRecordWithDept[];
    const buf = await exportCbnvXepLoaiToExcel(rows, "Tháng 11/2026", "Phòng CNTT");
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(buf);
    // Gói ZIP không được có mục thư mục ("xl/", "xl/charts/"…) — Excel báo file hỏng
    expect(Object.values(zip.files).filter((f) => f.dir)).toHaveLength(0);
    const chart = await zip.file("xl/charts/chart1.xml")!.async("string"); // biểu đồ Tỷ lệ xếp loại Ki
    expect(chart).toContain("<c:showBubbleSize"); // thẻ bắt buộc của nhãn dữ liệu — thiếu thì Excel báo file hỏng
    // Loại nội dung của biểu đồ phải đúng "drawingml.chart+xml" — sai thì Excel báo file hỏng
    expect(await zip.file("[Content_Types].xml")!.async("string")).toContain('PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"');
    // Mỗi cột dropdown đúng 1 vùng, không chồng nhau (chồng nhau -> Excel báo "We found a problem with some content")
    const sheetXml = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    expect([...sheetXml.matchAll(/<dataValidation [^>]*sqref="([^"]+)"/g)].map((m) => m[1])).toEqual(["I19:I118", "J19:J118", "K19:K118", "L19:L118"]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet("KQ xếp loại CBNV")!;
    expect(String(sheet.getCell(5, 1).value)).toContain("(THÁNG 11 NĂM 2026)");
    expect(sheet.getCell(18, 12).value).toBe("Xếp loại Ki");
    // Bảng tổng hợp: B = 1 người (50%), D = 1 người (50%)
    expect((sheet.getCell(11, 4).value as any).result).toBe(1);
    expect((sheet.getCell(13, 4).value as any).result).toBe(1);
    // Các cột danh sách giữ dạng dropdown trên dòng dữ liệu
    for (const col of [9, 10, 11, 12]) expect(sheet.getCell(19, col).dataValidation?.type).toBe("list");
    expect(sheet.getCell(20, 8).value).toBe(2.4);
    expect(sheet.getCell(20, 9).value).toBe("Gần đạt yêu cầu");
  });

  it("file mẫu import có đủ danh sách lựa chọn cho 4 cột dropdown", async () => {
    const buf = await buildCbnvXepLoaiImportTemplate({ departments: ["Phòng CNTT"] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const lookup = wb.getWorksheet("Danh mục")!;

    const readCol = (col: string, len: number) =>
      Array.from({ length: len }, (_, i) => lookup.getCell(`${col}${i + 1}`).value);

    expect(readCol("B", XEP_LOAI_KET_QUA_OPTIONS.length)).toEqual([
      "Vượt xa yêu cầu",
      "Vượt yêu cầu",
      "Đạt yêu cầu",
      "Gần đạt yêu cầu",
      "Không đạt yêu cầu",
      "Không đánh giá",
    ]);
    expect(readCol("C", TUAN_THU_DIA_DIEM_OPTIONS.length)).toEqual(["Tuân thủ", "Không tuân thủ"]);
    expect(readCol("D", TUAN_THU_NOI_QUY_OPTIONS.length)).toEqual([
      "Tuân thủ",
      "Vi phạm nhưng chưa đến mức bị xử lý kỷ luật",
      "Bị xử lý kỷ luật lao động",
    ]);
    expect(readCol("E", XEP_LOAI_OPTIONS.length)).toEqual(["A+", "A", "B", "C", "D", "K"]);
  });
});
