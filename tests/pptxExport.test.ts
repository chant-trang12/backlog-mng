import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { fillPptx, type FillData } from "../src/services/pptx.service.js";
import { buildSamplePptx } from "../src/services/pptxSample.service.js";
import { buildPreviewModel, fitScalesOf, mixedLayoutsOf } from "../src/services/pptxPreview.service.js";
import type { MixedBlock } from "../src/services/pptxMixed.js";

// ------------------------------------------------------------------
// Bộ kiểm tra xuất file PowerPoint: file KHÔNG bị hỏng (PowerPoint không
// phải "repair") + nội dung đọc ra đúng dữ liệu đã điền.
// ------------------------------------------------------------------

const unesc = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const textsOf = (xml: string) =>
  [...xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => unesc(m[1])).join("");

// Kiểm tra well-formed tối thiểu đủ phát hiện file hỏng: thẻ đóng/mở khớp,
// attribute có đủ ngoặc kép, không có & thô trong text.
function assertWellFormedXml(xml: string, label: string): void {
  const nameRe = /^[A-Za-z_:][A-Za-z0-9._:-]*/;
  const stack: string[] = [];
  let i = 0;
  while (i < xml.length) {
    if (xml.startsWith("<?", i)) {
      const e = xml.indexOf("?>", i);
      if (e < 0) throw new Error(`${label}: chưa đóng <?...?>`);
      i = e + 2;
      continue;
    }
    if (xml.startsWith("<!--", i)) {
      const e = xml.indexOf("-->", i);
      if (e < 0) throw new Error(`${label}: chưa đóng <!--...-->`);
      i = e + 3;
      continue;
    }
    if (xml.startsWith("</", i)) {
      const e = xml.indexOf(">", i);
      if (e < 0) throw new Error(`${label}: thẻ đóng thiếu '>'`);
      const name = xml.slice(i + 2, e).trim();
      const open = stack.pop();
      if (open !== name) throw new Error(`${label}: </${name}> không khớp <${open ?? "?"}> (còn: ${stack.join(",")})`);
      i = e + 1;
      continue;
    }
    if (xml[i] === "<") {
      const m = nameRe.exec(xml.slice(i + 1));
      if (!m) throw new Error(`${label}: thẻ không hợp lệ tại ${i}: ${xml.slice(i, i + 40)}`);
      let j = i + 1 + m[0].length;
      let selfClose = false;
      while (j < xml.length) {
        const ch = xml[j];
        if (ch === "/" && xml[j + 1] === ">") { selfClose = true; j += 2; break; }
        if (ch === ">") { j += 1; break; }
        if (/\s/.test(ch)) { j += 1; continue; }
        const am = /^[A-Za-z_:][A-Za-z0-9._:-]*\s*=\s*"/.exec(xml.slice(j));
        if (!am) throw new Error(`${label}: attribute sai trong <${m[0]}> tại ${j}: ${xml.slice(j, j + 40)}`);
        const end = xml.indexOf('"', j + am[0].length);
        if (end < 0) throw new Error(`${label}: attribute thiếu dấu " trong <${m[0]}>`);
        j = end + 1;
      }
      if (!selfClose) stack.push(m[0]);
      i = j;
      continue;
    }
    const next = xml.indexOf("<", i);
    const text = xml.slice(i, next < 0 ? xml.length : next);
    if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9A-Fa-f]+);)/.test(text)) throw new Error(`${label}: dấu & thô trong text: ${text.slice(0, 50)}`);
    i = next < 0 ? xml.length : next;
  }
  if (stack.length) throw new Error(`${label}: thiếu thẻ đóng cho ${stack.join(",")}`);
}

// Kiểm tra toàn bộ package .pptx theo những lỗi khiến PowerPoint "repair" xoá slide.
async function validatePptx(buffer: Buffer): Promise<string[]> {
  const zip = await JSZip.loadAsync(buffer);
  const names = Object.keys(zip.files);
  const problems: string[] = [];
  for (const name of names) {
    if (!/\.(xml|rels)$/.test(name)) continue;
    try {
      assertWellFormedXml(await zip.file(name)!.async("string"), name);
    } catch (e) {
      problems.push((e as Error).message);
    }
  }
  for (const name of names.filter((n) => /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/.test(n))) {
    const xml = await zip.file(name)!.async("string");
    const ids = [...xml.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => m[1]);
    const dups = [...new Set(ids.filter((v, k) => ids.indexOf(v) !== k))];
    if (dups.length) problems.push(`${name}: trùng p:cNvPr id ${dups.join(",")}`);
    for (const tm of xml.matchAll(/<a:tbl>[\s\S]*?<\/a:tbl>/g)) {
      const tbl = tm[0];
      const grid = (tbl.match(/<a:gridCol\b/g) ?? []).length;
      const rows = tbl.match(/<a:tr\b[\s\S]*?<\/a:tr>/g) ?? [];
      rows.forEach((tr, ri) => {
        const cells = [...tr.matchAll(/<a:tc\b[^>]*>/g)].map((m) => m[0]);
        if (cells.length === 0) problems.push(`${name}: hàng ${ri} của bảng không có ô nào`);
        const cover = cells.reduce((a, c) => a + (c.match(/gridSpan="(\d+)"/) ? Number(c.match(/gridSpan="(\d+)"/)![1]) : 1), 0);
        if (cover !== grid) problems.push(`${name}: hàng ${ri} phủ ${cover} cột khác số cột của bảng (${grid})`);
        if (cells.some((c) => c.includes("hMerge"))) problems.push(`${name}: hàng ${ri} còn ô hMerge (phải bỏ khỏi XML)`);
      });
    }
    const relsName = name.replace(/([^/]+)$/, "_rels/$1.rels");
    const relsXml = await zip.file(relsName)?.async("string");
    for (const m of xml.matchAll(/\br:(?:id|embed|link)="(rId\d+)"/g)) {
      if (!relsXml?.includes(`Id="${m[1]}"`)) problems.push(`${name}: thiếu quan hệ ${m[1]} trong ${relsName}`);
    }
  }
  for (const name of names.filter((n) => n.endsWith(".rels"))) {
    const relsXml = await zip.file(name)!.async("string");
    for (const m of relsXml.matchAll(/Target="([^"]+)"/g)) {
      const t = m[1];
      if (/^(https?:|mailto:|external)/i.test(t)) continue;
      const parts = (name.replace(/_rels\/.*$/, "").replace(/[^/]*$/, "") + t).split("/");
      const out: string[] = [];
      for (const p of parts) {
        if (p === "..") out.pop();
        else if (p !== "." && p !== "") out.push(p);
      }
      if (!zip.file(out.join("/"))) problems.push(`${name}: target không tồn tại: ${t}`);
    }
  }
  const ct = await zip.file("[Content_Types].xml")!.async("string");
  for (const name of names) {
    if (/^ppt\/(slides|notesSlides|comments)\/[^/]+\.xml$/.test(name) || name === "ppt/commentAuthors.xml") {
      if (!ct.includes(`PartName="/${name}"`)) problems.push(`[Content_Types].xml thiếu override /${name}`);
    }
    const ext = /\.([a-z0-9]+)$/i.exec(name);
    if (ext && /^ppt\/media\//.test(name) && !new RegExp(`Extension="${ext[1]}"`, "i").test(ct)) {
      problems.push(`[Content_Types].xml thiếu Default Extension ${ext[1]}`);
    }
  }
  for (const name of names.filter((n) => /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/.test(n))) {
    const xml = await zip.file(name)!.async("string");
    if (/[{{]{2}|[}}]{2}/.test(textsOf(xml))) problems.push(`${name}: còn mã giữ chỗ {{...}} chưa được điền`);
  }
  return problems;
}

const slideXmlOf = async (buffer: Buffer, no: number): Promise<string> => {
  const zip = await JSZip.loadAsync(buffer);
  return zip.file(`ppt/slides/slide${no}.xml`)!.async("string");
};

// Ảnh PNG 1x1 hợp lệ (đọc được chiều rộng/cao ở offset 16/20).
const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

// Mẫu tối tự có: slide chứa khung {{anh_kq}} (ảnh) + Notes chứa {{ghi_chu}}.
async function buildImageNotesTemplate(): Promise<Buffer> {
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const zip = new JSZip();
  const sp = (id: number, name: string, x: number, y: number, text: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="4572000" cy="2743200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="vi-VN" sz="1800"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/notesSlides/notesSlide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/></Types>`,
  );
  zip.file(
    "ppt/slides/slide1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${sp(2, "Ảnh", 0, 0, "{{anh_kq}}")}${sp(3, "Chữ", 0, 3200400, "Trước ảnh")}</p:spTree></p:cSld></p:sld>`,
  );
  zip.file(
    "ppt/slides/_rels/slide1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>`,
  );
  zip.file(
    "ppt/notesSlides/notesSlide1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:notes ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr><p:sp><p:nvSpPr><p:cNvPr id="2" name="Ghi chú"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4572000" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="vi-VN" sz="1200"/><a:t>{{ghi_chu}}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>`,
  );
  zip.file(
    "ppt/notesSlides/_rels/notesSlide1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide1.xml"/></Relationships>`,
  );
  zip.file("ppt/slideLayouts/slideLayout1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld></p:sldLayout>`);
  zip.file(
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`,
  );
  zip.file(
    "ppt/slideMasters/slideMaster1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:sldMaster>`,
  );
  zip.file(
    "ppt/slideMasters/_rels/slideMaster1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>`,
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

describe("Xuất file PowerPoint — file hợp lệ + nội dung đúng", () => {
  it("mẫu tháng điền đủ mọi loại dữ liệu -> file chuẩn PowerPoint, đúng nội dung", async () => {
    const data: FillData = {
      ky_bao_cao: { kind: "auto", text: "Tháng 10/2026" },
      ket_qua_kd: {
        kind: "table",
        rows: [
          { ten: "Doanh thu & lợi nhuận", don_vi: "Tỷ đồng", ke_hoach: "120", thuc_hien: "135", ty_le: "112%" },
          { ten: "Số khách hàng mới", don_vi: "KHS", ke_hoach: "500", thuc_hien: "410", ty_le: "82%" },
        ],
      },
      cv_hoan_thanh: { kind: "list", items: ["Xây dựng dashboard **CRM** vận hành", "Số hoá quy trình phê duyệt"] },
      cv_dang_lam: { kind: "list", items: ["Tích hợp API đối tác Bảo Hiểm"] },
      ton_tai: { kind: "list", items: [] },
      ke_hoach: { kind: "paragraph", text: 'Mở rộng hệ thống <mới> & "nhân bản"\nHoàn thiện **báo cáo tự động**' },
    };
    const out = await fillPptx(await buildSamplePptx("month"), data);
    expect(await validatePptx(out)).toEqual([]);

    const s1 = await slideXmlOf(out, 1);
    expect(textsOf(s1)).toContain("Tháng 10/2026");
    const s2 = await slideXmlOf(out, 2);
    const s2text = textsOf(s2);
    expect(s2text).toContain("Doanh thu & lợi nhuận"); // & được escape rồi giải mã đúng
    expect(s2text).toContain("112%");
    expect(s2text).toContain("Số khách hàng mới");
    expect((s2.match(/<a:tr\b/g) ?? []).length).toBe(3); // tiêu đề + 2 dòng dữ liệu
    const s3 = await slideXmlOf(out, 3);
    expect(textsOf(s3)).toContain("Xây dựng dashboard CRM vận hành");
    expect(s3).toMatch(/<a:r><a:rPr[^>]*b="1"[^>]*>(?:(?!<\/a:r>)[\s\S])*?<a:t>CRM<\/a:t><\/a:r>/); // **CRM** in đậm
    const s6 = await slideXmlOf(out, 6);
    const s6text = textsOf(s6);
    expect(s6text).toContain('Mở rộng hệ thống <mới> & "nhân bản"');
    expect(s6text).toContain("Hoàn thiện báo cáo tự động");
    expect(s6).toContain('<a:t>Mở rộng hệ thống &lt;mới&gt; &amp; "nhân bản"</a:t>'); // escape đúng trong XML
    expect((s6.match(/<a:p>/g) ?? []).length).toBeGreaterThanOrEqual(4); // mỗi dòng 1 đoạn văn riêng (2 dòng + 2 tiêu đề)
    expect(s6).toMatch(/<a:r><a:rPr[^>]*b="1"[^>]*>(?:(?!<\/a:r>)[\s\S])*?<a:t>báo cáo tự động<\/a:t><\/a:r>/);
  });

  it("mã không có dữ liệu / dữ liệu rỗng -> xoá sạch mã giữ chỗ, file vẫn hợp lệ", async () => {
    const out = await fillPptx(await buildSamplePptx("month"), { ky_bao_cao: { kind: "auto", text: "Tháng 12/2026" } });
    expect(await validatePptx(out)).toEqual([]);
    const all = await Promise.all([2, 3, 4, 5, 6].map((n) => slideXmlOf(out, n).then(textsOf)));
    for (const t of all) {
      expect(t).not.toContain("{{");
      expect(t).not.toContain("ket_qua_kd");
    }
  });

  it("ký tự đặc biệt (& < > \" tiếng Việt có dấu) trong bảng/danh sách -> XML vẫn chuẩn, đọc ra đúng nguyên văn", async () => {
    const tricky = 'A&B <C> "D" <E&F> tiếng Việt có dấu: đường nối Đắk Lắk';
    const data: FillData = {
      ket_qua_kd: { kind: "table", rows: [{ ten: tricky, don_vi: "x&y", ke_hoach: "1<2", thuc_hien: "3>2", ty_le: "&" }] },
      cv_hoan_thanh: { kind: "list", items: [tricky] },
    };
    const out = await fillPptx(await buildSamplePptx("month"), data);
    expect(await validatePptx(out)).toEqual([]);
    const s2 = textsOf(await slideXmlOf(out, 2));
    expect(s2).toContain(tricky);
    expect(s2).toContain("x&y");
    expect(textsOf(await slideXmlOf(out, 3))).toContain(tricky);
  });

  it("ảnh + chú thích: thay khung chữ bằng p:pic, nối rels/media/[Content_Types] đầy đủ", async () => {
    const tpl = await buildImageNotesTemplate();
    const out = await fillPptx(tpl, {
      anh_kq: { kind: "image", image: { data: PNG_1PX, ext: "png", caption: "Hình 1: Kết quả & tiến độ" } },
      ghi_chu: { kind: "auto", text: "Ghi chú <quan trọng> & cần nhớ" },
    });
    expect(await validatePptx(out)).toEqual([]);
    const zip = await JSZip.loadAsync(out);
    const s1 = await slideXmlOf(out, 1);
    expect(s1).toContain("<p:pic>");
    expect(s1).toContain('descr="Hình 1: Kết quả &amp; tiến độ"');
    expect(textsOf(s1)).toContain("Hình 1: Kết quả & tiến độ");
    expect(zip.file("ppt/media/report_image1.png")).toBeTruthy();
    const rels = await zip.file("ppt/slides/_rels/slide1.xml.rels")!.async("string");
    expect(rels).toContain('Id="rIdRptImg1"');
    const notes = await zip.file("ppt/notesSlides/notesSlide1.xml")!.async("string");
    expect(textsOf(notes)).toContain("Ghi chú <quan trọng> & cần nhớ");
  });

  it("góp ý slide (comments): part + tác giả + [Content_Types] đầy đủ, nội dung đúng", async () => {
    const out = await fillPptx(await buildSamplePptx("month"), { ky_bao_cao: { kind: "auto", text: "Tháng 10/2026" } }, [
      { slide_no: 3, author: "Nguyễn Văn An", date: new Date("2026-12-11T02:30:00.000Z"), text: "Bổ sung số liệu <cụ thể> & nguồn" },
      { slide_no: 3, author: "Nguyễn Văn An", date: new Date("2026-12-11T03:00:00.000Z"), text: "Đã xử lý xong" },
    ]);
    expect(await validatePptx(out)).toEqual([]);
    const zip = await JSZip.loadAsync(out);
    expect(zip.file("ppt/commentAuthors.xml")).toBeTruthy();
    expect(zip.file("ppt/comments/comment1.xml")).toBeTruthy();
    const cm = await zip.file("ppt/comments/comment1.xml")!.async("string");
    expect(cm).toContain("Bổ sung số liệu &lt;cụ thể&gt; &amp; nguồn");
    expect((cm.match(/<p:cm\b/g) ?? []).length).toBe(2);
    const presRels = await zip.file("ppt/_rels/presentation.xml.rels")!.async("string");
    expect(presRels).toContain("commentAuthors.xml");
  });

  it("nội dung hỗn hợp có bảng tiêu đề 2 tầng (gộp ô) -> bảng XML KHÔNG vượt số cột (lỗi repair trắng slide)", async () => {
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
    const tpl = await buildSamplePptx("year");
    const data: FillData = { danh_gia: { kind: "mixed", blocks } };
    const m = await buildPreviewModel(tpl, data, { reportId: 1, rowIds: new Map() });
    const out = await fillPptx(tpl, data, [], fitScalesOf(m), mixedLayoutsOf(m));
    expect(await validatePptx(out)).toEqual([]);
    const zip = await JSZip.loadAsync(out);
    const xml = (await Promise.all(Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).map((f) => zip.file(f)!.async("string")))).join("");
    expect(xml).toContain("<a:tbl>");
    expect(xml).toContain('gridSpan="2"');
    expect(xml).toContain('rowSpan="2"');
    expect(xml).toContain('vMerge="1"');
    expect(xml).not.toContain("hMerge");
    expect(textsOf(xml)).toContain("Tồn tại 2");
    expect(textsOf(xml)).toContain("Khối A");
    expect(textsOf(xml)).toContain("Đã xử lý");
  });

  it("nội dung hỗn hợp thiếu dàn trang (không build preview) -> bỏ khung, file vẫn hợp lệ", async () => {
    const blocks: MixedBlock[] = [{ id: "a", type: "text", text: "Nội dung nào đó" }];
    const out = await fillPptx(await buildSamplePptx("year"), { danh_gia: { kind: "mixed", blocks } });
    expect(await validatePptx(out)).toEqual([]);
    expect(textsOf(await slideXmlOf(out, 6))).not.toContain("Nội dung nào đó");
  });

  it("danh sách có xuống dòng lẫn trong item + **đậm** -> thẻ <a:br> đủ đóng (rPr có con: solidFill/latin)", async () => {
    // Lỗi thật: regex lấy rPr của run mẫu dừng ở "/>" đầu tiên (nằm trong <a:latin .../>)
    // -> <a:br><a:rPr ...><a:latin .../></a:br> thiếu </a:rPr> -> XML hỏng, PowerPoint repair.
    const data: FillData = {
      cv_hoan_thanh: { kind: "list", items: ["Dòng đầu\n**Đánh giá đậm:** Tỷ lệ triển khai còn thấp (~30%), khâu chấm điểm còn chậm."] },
    };
    const out = await fillPptx(await buildSamplePptx("month"), data);
    expect(await validatePptx(out)).toEqual([]);
    const s3 = await slideXmlOf(out, 3);
    expect(s3).toContain("<a:br>");
    // <a:br> phải chứa rPr ĐỦ cả thẻ (có </a:rPr> trước khi đóng </a:br>)
    expect(s3).toMatch(/<a:br><a:rPr\b[^>]*>(?:(?!<\/a:rPr>)[\s\S])*<\/a:rPr><\/a:br>/);
    expect(textsOf(s3)).toContain("Dòng đầu");
    expect(textsOf(s3)).toContain("Tỷ lệ triển khai còn thấp (~30%)");
    expect(textsOf(s3)).toContain("Đánh giá đậm:");
    expect(s3).toMatch(/<a:r><a:rPr[^>]*b="1"[^>]*>(?:(?!<\/a:r>)[\s\S])*?<a:t>Đánh giá đậm:<\/a:t><\/a:r>/);
  });

  it("xuất lặp lại 2 lần từ cùng mẫu -> cả hai file đều hợp lệ (id ảnh/khung không đụng nhau)", async () => {
    const tpl = await buildImageNotesTemplate();
    const data: FillData = { anh_kq: { kind: "image", image: { data: PNG_1PX, ext: "png" } } };
    const a = await fillPptx(tpl, data);
    const b = await fillPptx(tpl, data);
    expect(await validatePptx(a)).toEqual([]);
    expect(await validatePptx(b)).toEqual([]);
  });
});
