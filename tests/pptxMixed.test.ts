import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { layoutMixed, type MixedBlock } from "../src/services/pptxMixed.js";
import { buildSamplePptx } from "../src/services/pptxSample.service.js";
import { buildPreviewModel, fitScalesOf, mixedLayoutsOf } from "../src/services/pptxPreview.service.js";
import { fillPptx, type FillData } from "../src/services/pptx.service.js";
import { sanitizeContent } from "../src/services/report.service.js";

// Đầu mục "Nội dung hỗn hợp": đoạn văn + danh sách + bảng tự do trong cùng 1 vùng {{mã}}.
const blocks: MixedBlock[] = [
  { id: "a", type: "text", text: "Tình hình **PCCC** quý IV" },
  { id: "b", type: "list", style: "bullet", text: "Tồn tại 1\nTồn tại 2" },
  {
    id: "c",
    type: "table",
    groups: ["", "Số lượng", "Số lượng"],
    columns: ["Đơn vị", "Đã xử lý", "Còn tồn"],
    rows: [["Khối A", "3", "1"], ["Tổng", "3", "1"]],
    total: true,
  },
];

describe("Nội dung hỗn hợp", () => {
  it("sanitize: giữ khối hợp lệ, bỏ loại lạ, giữ mảng nhóm tiêu đề khi bật (kể cả rỗng)", () => {
    const c = sanitizeContent("mixed", {
      blocks: [...blocks, { id: "x", type: "image" }, { id: "d", type: "table", groups: ["", ""], columns: ["A", "B"], rows: [["1", "2"]] }],
    });
    expect(c.blocks!.map((b) => b.type)).toEqual(["text", "list", "table", "table"]);
    expect(c.blocks![3].groups).toEqual(["", ""]);
  });

  it("layout: bảng tiêu đề 2 tầng gộp ô nhóm, cột trống nhóm gộp dọc; dòng Tổng in đậm", () => {
    const l = layoutMixed("x", blocks, { x: 0, y: 0, w: 8e6, h: 4e6 }, 18);
    const tbl = l.parts.find((p) => p.type === "table")!;
    if (tbl.type !== "table") throw new Error();
    expect(tbl.rows).toHaveLength(4); // nhóm + tiêu đề + 2 dòng
    expect(tbl.rows[0].cells[0].rowSpan).toBe(2);
    expect(tbl.rows[0].cells[1].span).toBe(2);
    expect(tbl.rows[0].cells[2].hMerge).toBe(true);
    expect(tbl.rows[1].cells[0].vMerge).toBe(true);
    expect(tbl.rows[3].cells.every((c) => c.bold)).toBe(true);
    expect(l.scale).toBe(1);
  });

  it("layout: nội dung dài tự co chữ để vừa khung", () => {
    const many: MixedBlock[] = [{ id: "l", type: "list", text: Array.from({ length: 14 }, (_, i) => `Dòng nội dung số ${i + 1} khá dài để xuống dòng`).join("\n") }];
    const l = layoutMixed("x", many, { x: 0, y: 0, w: 6e6, h: 2.5e6 }, 18);
    expect(l.scale).toBeLessThan(1);
  });

  it("không chồng chữ / không mất chữ: các phần nối tiếp không đè nhau, nằm trong vùng; nội dung rất dài vẫn co cho vừa (≥40%) và báo rút gọn", () => {
    const long: MixedBlock[] = [
      ...blocks,
      { id: "l", type: "list", text: Array.from({ length: 12 }, (_, i) => `Ý số ${i + 1}: nội dung khá dài cần xuống dòng trong khung`).join("\n") },
    ];
    const box = { x: 0, y: 0, w: 7e6, h: 3e6 };
    const l = layoutMixed("x", long, box, 18);
    for (let i = 1; i < l.parts.length; i++) expect(l.parts[i].y).toBeGreaterThanOrEqual(l.parts[i - 1].y + l.parts[i - 1].h);
    const last = l.parts[l.parts.length - 1];
    expect(last.y + last.h).toBeLessThanOrEqual(box.h);
    expect(l.scale).toBeLessThan(0.55);
    expect(l.overflow).toBe(true); // vừa khung nhưng chữ nhỏ -> cảnh báo rút gọn
  });

  it("xem trước + xuất PowerPoint: vẽ đoạn văn/danh sách + bảng thật thay cho {{mã}}", async () => {
    const data: FillData = { danh_gia: { kind: "mixed", blocks } };
    const tpl = await buildSamplePptx("quarter");
    const m = await buildPreviewModel(tpl, data, { reportId: 1, rowIds: new Map() });
    const shapes = m.slides.flatMap((s) => s.shapes);
    const t = shapes.find((s) => s.t === "table" && s.codes?.includes("danh_gia"))!;
    expect(t.rows![0].cells[0].rowspan).toBe(2);
    expect(JSON.stringify(shapes)).toContain("Tồn tại 2");

    const out = await fillPptx(tpl, data, undefined, fitScalesOf(m), mixedLayoutsOf(m));
    const zip = await JSZip.loadAsync(out);
    const xml = (await Promise.all(Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).map((f) => zip.file(f)!.async("string")))).join("");
    expect(xml).toContain("<a:tbl>");
    expect(xml).toContain('gridSpan="2"');
    expect(xml).toContain('rowSpan="2"');
    expect(xml).toContain("Tồn tại 2");
    expect(xml).not.toContain("{{danh_gia}}");
  });
});
