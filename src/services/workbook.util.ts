import ExcelJS from "exceljs";
import { stripHtmlChars } from "../utils/sanitize.util.js";

const HEADER_FILL = "FF632423"; // đỏ mận đậm — đồng bộ với export Backlog
const HEADER_FONT = "FFFFFFFF";

// Bỏ dấu tiếng Việt + hạ chữ thường + gộp khoảng trắng, để so khớp tên cột
// linh hoạt (người dùng gõ "Nhiem vu", "NHIỆM VỤ", "nhiem_vu"...).
export function normalizeHeader(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Tìm tên cột thực trong file khớp với 1 trong các key (đã hoặc chưa chuẩn hoá).
export function pickColumn(headers: string[], keys: string[]): string | undefined {
  const norm = keys.map(normalizeHeader);
  return headers.find((h) => norm.includes(normalizeHeader(h)));
}

// Dựng file .xlsx mẫu: dòng 1 tiêu đề (nền đỏ mận, chữ trắng, đóng băng),
// kèm vài dòng ví dụ. `dropdowns` (tuỳ chọn): mỗi phần tử gắn 1 danh sách
// chọn (data validation) cho 1 cột — danh sách được ghi vào sheet ẩn
// "Danh mục" rồi tham chiếu theo range.
export async function buildTemplateWorkbook(
  sheetName: string,
  columns: { header: string; width: number }[],
  sampleRows: (string | number)[][],
  dropdowns: { column: number; options: string[] }[] = [],
): Promise<ExcelJS.Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "backlog-manager";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName);
  sheet.columns = columns;

  sheet.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: HEADER_FONT } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
  });
  sheet.getRow(1).height = 24;
  sampleRows.forEach((r) => sheet.addRow(r));
  sheet.views = [{ state: "frozen", ySplit: 1 }];

  const active = dropdowns.filter((d) => d.options.length > 0);
  if (active.length > 0) {
    const lookup = workbook.addWorksheet("Danh mục", { state: "hidden" });
    const VALID_ROWS = 500;
    active.forEach((d, idx) => {
      const colLetter = String.fromCharCode(65 + idx); // A, B, C...
      d.options.forEach((opt, r) => {
        lookup.getCell(`${colLetter}${r + 1}`).value = opt;
      });
      const ref = `'Danh mục'!$${colLetter}$1:$${colLetter}$${d.options.length}`;
      addListValidation(sheet, d.column, 2, VALID_ROWS + 1, ref);
    });
  }

  return workbook.xlsx.writeBuffer();
}

// Chuyển 1 ô ngày (nhiều định dạng) về "YYYY-MM-DD"; rỗng nếu không parse được.
export function parseDateToIso(text: string): string {
  const t = (text ?? "").trim();
  if (!t) return "";
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = t.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const d = new Date(t);
  if (!Number.isNaN(d.getTime())) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return "";
}

// Chuyển giá trị 1 ô Excel về chuỗi phẳng — xử lý Date, kết quả công thức,
// rich text (exceljs trả về object { result, text, richText, ... }) và Số
// định dạng Phần trăm: Excel lưu 100% dưới dạng số 1 (không phải 100) —
// nếu không quy đổi theo numFmt, "100%" trong file sẽ đọc thành 1.
export function cellToText(cell: ExcelJS.Cell): string {
  const value = cell.value;
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    return `${String(value.getDate()).padStart(2, "0")}/${String(value.getMonth() + 1).padStart(2, "0")}/${value.getFullYear()}`;
  }
  if (typeof value === "number") {
    const fmt = cell.numFmt || "";
    if (fmt.includes("%")) {
      return String(Math.round(value * 10000) / 100);
    }
    return String(value);
  }
  if (typeof value === "object") {
    const withResult = value as { result?: unknown; text?: unknown };
    // ATTT (Stored XSS): nội dung ô Excel do người dùng upload — strip ký tự
    // tạo thẻ HTML trước khi lưu xuống DB, giống request ghi trên /api.
    if (withResult.result !== undefined) return stripHtmlChars(String(withResult.result));
    if (withResult.text !== undefined) return stripHtmlChars(String(withResult.text));
    return "";
  }
  return stripHtmlChars(String(value));
}

// Như cellToText nhưng Date giữ cả GIỜ:PHÚT ("dd/mm/yyyy hh:mm") — dùng cho
// các cột thời điểm (giờ/phút) khi import, ví dụ "Thời điểm ghi nhận sự cố".
export function cellToDateTimeText(cell: ExcelJS.Cell): string {
  const value = cell.value;
  if (value instanceof Date) {
    const pad = (n: number) => String(n).padStart(2, "0");
    const time = `${pad(value.getHours())}:${pad(value.getMinutes())}`;
    const date = `${pad(value.getDate())}/${pad(value.getMonth() + 1)}/${value.getFullYear()}`;
    return time === "00:00" ? date : `${date} ${time}`;
  }
  return cellToText(cell);
}

// Dò dòng tiêu đề cột THẬT trong N dòng đầu — không cứng "luôn là dòng 1".
// File .xlsx Xuất Excel của app (export.service.ts) có dòng 1 là Ô GỘP tiêu
// đề báo cáo (VD "Yêu cầu tính năng") rồi mới tới dòng tiêu đề cột thật ở
// dòng 3; nếu người dùng Xuất Excel rồi sửa lại để Nhập Excel lại (round-
// trip, quy trình user thường dùng), đọc cứng dòng 1 sẽ ra "header" chỉ có
// đúng 1 giá trị lặp lại (ô gộp đọc qua eachCell trả về cùng 1 giá trị ở
// mọi ô trong vùng gộp) — không khớp được cột nào, báo lỗi "Không tìm thấy
// cột...". Dò: dòng ĐẦU TIÊN (tối đa 10 dòng) có từ 2 giá trị KHÁC NHAU trở
// lên mới coi là dòng tiêu đề cột thật; dòng chỉ có 1 giá trị lặp (ô gộp)
// hoặc rỗng thì bỏ qua, dò tiếp xuống dưới. File mẫu/template thông thường
// (header luôn ở dòng 1, không ô gộp) vẫn ra đúng dòng 1 ngay ở lượt dò đầu
// tiên — không đổi hành vi cũ cho các file nhập bình thường.
function findHeaderRowIndex(
  sheet: ExcelJS.Worksheet,
  toText: (cell: ExcelJS.Cell) => string,
  headerMatch?: (vals: string[]) => boolean,
): number {
  const maxScan = Math.min(headerMatch ? 40 : 10, sheet.rowCount);
  for (let r = 1; r <= maxScan; r++) {
    const vals: string[] = [];
    sheet.getRow(r).eachCell({ includeEmpty: false }, (cell) => {
      const text = toText(cell).trim();
      if (text) vals.push(text);
    });
    if (headerMatch ? headerMatch(vals) : new Set(vals).size >= 2) return r;
  }
  return 1; // không dò được dòng nào hợp lệ — giữ hành vi cũ (dòng 1)
}

// Đọc worksheet đầu tiên: dòng tiêu đề cột (xem findHeaderRowIndex — thường
// là dòng 1, trừ file Xuất Excel có dòng tiêu đề báo cáo gộp ở trên), các
// dòng sau là dữ liệu. Trả về mảng bản ghi keyed theo tiêu đề cột (đã trim).
// Dòng trống bị bỏ qua. opts.dateWithTime: đọc ô kiểu Date kèm giờ:phút
// (cho cột thời điểm sự cố).
export async function parseFirstSheet(
  buffer: Buffer,
  opts: { dateWithTime?: boolean; headerMatch?: (vals: string[]) => boolean } = {},
): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  const toText = (cell: ExcelJS.Cell) =>
    opts.dateWithTime ? cellToDateTimeText(cell) : cellToText(cell);
  const workbook = new ExcelJS.Workbook();
  // exceljs khai báo tham số Buffer không khớp kiểu Buffer<ArrayBufferLike>
  // của @types/node hiện tại — tương thích lúc chạy, chỉ lệch kiểu tĩnh.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await workbook.xlsx.load(Buffer.from(buffer) as any);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { headers: [], rows: [] };

  const headerRowIndex = findHeaderRowIndex(sheet, toText, opts.headerMatch);
  const headerRow = sheet.getRow(headerRowIndex);

  // Bố cục tiêu đề 2 HÀNG có ô nhóm gộp ngang (file mẫu/xuất của "KQ xếp
  // loại CBNV": hàng trên = nhãn cột trái + ô nhóm "Kết quả hoàn thành
  // nhiệm vụ/công việc..." + nhãn phải; hàng dưới = tên cột con). Khi đó
  // dòng tiêu đề THẬT là dòng DƯỚI: gộp tên cột = giá trị dòng dưới (ô
  // tươi), fallback giá trị dòng trên (master của ô gộp dọc). Điều kiện
  // nhận diện: dòng tiêu đề ứng viên chứa ô GỘP NGANG (slave khác cột
  // master) VÀ dòng kế dưới có ≥2 giá trị tươi khác nhau + có ô gộp dọc
  // nối từ dòng trên — file tiêu đề 1 hàng thường (không gộp) không bao
  // giờ rơi vào nhánh này, hành vi cũ giữ nguyên.
  let headers: string[] = [];
  let firstDataRowIndex = headerRowIndex + 1;
  let hasHorizontalGroupMerge = false;
  headerRow.eachCell({ includeEmpty: false }, (cell) => {
    if (cell.isMerged && Number(cell.master.row) === headerRowIndex && Number(cell.master.col) !== Number(cell.col)) {
      hasHorizontalGroupMerge = true;
    }
  });
  if (hasHorizontalGroupMerge && headerRowIndex < sheet.rowCount) {
    const nextRow = sheet.getRow(headerRowIndex + 1);
    const freshValues = new Set<string>();
    let hasVerticalSlave = false;
    nextRow.eachCell({ includeEmpty: false }, (cell) => {
      if (cell.isMerged && Number(cell.master.row) < headerRowIndex + 1) {
        hasVerticalSlave = true;
        return;
      }
      const text = toText(cell).trim();
      if (text) freshValues.add(text);
    });
    if (hasVerticalSlave && freshValues.size >= 2) {
      const colCount = Math.max(headerRow.cellCount, nextRow.cellCount);
      for (let c = 1; c <= colCount; c++) {
        const nextCell = nextRow.getCell(c);
        const nextIsSlave = nextCell.isMerged && Number(nextCell.master.row) < headerRowIndex + 1;
        const text = (nextIsSlave ? "" : toText(nextCell).trim()) || toText(headerRow.getCell(c)).trim();
        if (text) headers.push(text);
      }
      firstDataRowIndex = headerRowIndex + 2;
    }
  }
  if (headers.length === 0) {
    headerRow.eachCell({ includeEmpty: false }, (cell) => {
      const text = toText(cell).trim();
      if (text) headers.push(text);
    });
  }

  const rows: Record<string, string>[] = [];
  for (let r = firstDataRowIndex; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    if (row.cellCount === 0) continue;
    const isEmpty = headers.every((_, i) => toText(row.getCell(i + 1)).trim() === "");
    if (isEmpty) continue;

    // Excel gộp ô theo chiều dọc (VD: cột Team/Nhiệm vụ gộp 3 dòng cho 1
    // việc, nhưng cột "Điều kiện đảm bảo" liệt kê riêng từng dòng) khiến mỗi
    // dòng vật lý đọc ra tưởng là 1 bản ghi riêng — 1 việc thực tế bị tách
    // thành nhiều dòng import. Nhận diện: nếu cột có dữ liệu ĐẦU TIÊN của
    // dòng này là phần tiếp nối của ô gộp bắt đầu từ dòng trước (cell.master
    // ở dòng nhỏ hơn r), coi đây là dòng nối tiếp của bản ghi trước — các cột
    // KHÔNG gộp (có giá trị riêng ở dòng này) được nối thêm (xuống dòng) vào
    // giá trị đã có, thay vì tạo bản ghi mới. File không dùng merge thì hành
    // vi giữ nguyên như cũ (isMerged luôn false).
    let firstNonEmptyCol = -1;
    for (let i = 0; i < headers.length; i++) {
      if (toText(row.getCell(i + 1)).trim() !== "") {
        firstNonEmptyCol = i;
        break;
      }
    }
    const firstCell = firstNonEmptyCol >= 0 ? row.getCell(firstNonEmptyCol + 1) : null;
    // exceljs khai báo `Cell.row` là string (kiểu dùng chung với Address) dù
    // lúc chạy luôn trả về number — ép kiểu để so sánh đúng.
    const isContinuation =
      rows.length > 0 && !!firstCell?.isMerged && Number(firstCell.master.row) < r;

    if (isContinuation) {
      const target = rows[rows.length - 1];
      headers.forEach((header, i) => {
        const cell = row.getCell(i + 1);
        const isFreshHere = !(cell.isMerged && Number(cell.master.row) < r);
        if (!isFreshHere) return; // kế thừa từ ô gộp — đã có sẵn ở dòng gốc
        const val = toText(cell).trim();
        if (!val || target[header] === val) return;
        target[header] = target[header] ? `${target[header]}\n${val}` : val;
      });
      continue;
    }

    const rowData: Record<string, string> = {};
    headers.forEach((header, i) => {
      rowData[header] = toText(row.getCell(i + 1));
    });
    rows.push(rowData);
  }

  return { headers, rows };
}

// Gắn danh sách chọn (Data Validation dạng list) cho CẢ một đoạn cột bằng MỘT vùng (VD "I19:I118").
// Không gán từng ô: exceljs gộp các ô theo thứ tự chuỗi địa chỉ ("I100" đứng trước "I19") nên sinh ra các vùng
// chồng lên nhau -> Excel báo file hỏng ("We found a problem with some content…").
export function addListValidation(sheet: ExcelJS.Worksheet, column: number, fromRow: number, toRow: number, formula: string): void {
  const col = sheet.getColumn(column).letter;
  (sheet as any).dataValidations.add(`${col}${fromRow}:${col}${toRow}`, { type: "list", allowBlank: true, showErrorMessage: false, formulae: [formula] });
}
