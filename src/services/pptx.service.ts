import JSZip from "jszip";
import { mixedToXml, type MixedBlock, type MixedLayout } from "./pptxMixed.js";

// Đọc/điền file mẫu .pptx bằng JSZip + thao tác trực tiếp trên XML slide.
// Quy ước mã giữ chỗ (đặt trong ô văn bản/ô bảng của slide):
//   {{ma}}          — danh sách gạch đầu dòng / đoạn văn / tự điền / bảng dạng dòng chữ
//   {{ma.ten}} {{ma.don_vi}} {{ma.ke_hoach}} {{ma.thuc_hien}} {{ma.ty_le}}
//                   — đặt trong 1 HÀNG của bảng PowerPoint: hàng đó được nhân bản cho mỗi chỉ tiêu.
// PowerPoint hay tách 1 mã thành nhiều "run" (gõ dở, sửa lỗi chính tả...) nên trước khi quét/điền,
// mọi đoạn văn có "{{" được gộp lại thành 1 run (giữ định dạng của run đầu).

export interface ScannedCode {
  code: string;
  slide_no: number;
  has_row_tokens: boolean;
}

// Mã gồm chữ (cả chữ có dấu tiếng Việt, VD "tieu_de_cđs"), số và dấu gạch dưới; chuẩn hoá NFC để khớp dữ liệu đã lưu.
const TOKEN_RE = /\{\{\s*([\p{L}\p{N}_]+)(?:\.([\p{L}\p{N}_]+))?\s*\}\}/gu;
const nfc = (s: string) => s.normalize("NFC");
const PARA_RE = /<a:p(?:\s[^>]*)?>[\s\S]*?<\/a:p>/g;
const RUN_RE = /<a:r(?:\s[^>]*)?>[\s\S]*?<\/a:r>/g;
const ROW_RE = /<a:tr(?:\s[^>]*)?>[\s\S]*?<\/a:tr>/g;

const unesc = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
// Ký tự điều khiển (dán từ Word/Excel hay dính) KHÔNG hợp lệ trong XML 1.0 —
// phải loại trước khi nhúng vào XML, không là PowerPoint coi file hỏng.
const stripInvalidXmlChars = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
export const esc = (s: string) => stripInvalidXmlChars(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function runText(run: string): string {
  const m = run.match(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/);
  return m ? unesc(m[1]) : "";
}
function paragraphText(p: string): string {
  return (p.match(RUN_RE) ?? []).map(runText).join("");
}
function setRunText(run: string, text: string): string {
  const t = `<a:t>${esc(text)}</a:t>`;
  return /<a:t(?:\s[^>]*)?>[\s\S]*?<\/a:t>|<a:t\s*\/>/.test(run)
    ? run.replace(/<a:t(?:\s[^>]*)?>[\s\S]*?<\/a:t>|<a:t\s*\/>/, t)
    : run.replace(/<\/a:r>$/, `${t}</a:r>`);
}

// Gộp các run của đoạn văn chứa "{{" thành 1 run (giữ định dạng run đầu).
function mergeRunsInParagraph(p: string): string {
  const runs = p.match(RUN_RE);
  if (!runs || runs.length === 0) return p;
  const full = runs.map(runText).join("");
  if (!full.includes("{{")) return p;
  let first = true;
  return p.replace(RUN_RE, (run) => {
    if (first) {
      first = false;
      return setRunText(run, full);
    }
    return "";
  });
}
function normalizeXml(xml: string): string {
  return xml.replace(PARA_RE, (p) => (p.includes("{{") || (p.match(RUN_RE) ?? []).length > 1 ? mergeRunsInParagraph(p) : p));
}

function slideEntries(zip: JSZip): { name: string; no: number }[] {
  return Object.keys(zip.files)
    .map((name) => ({ name, m: name.match(/^ppt\/slides\/slide(\d+)\.xml$/) }))
    .filter((x) => x.m)
    .map((x) => ({ name: x.name, no: Number(x.m![1]) }))
    .sort((a, b) => a.no - b.no);
}

// Phần GHI CHÚ thuyết trình (khung Notes dưới slide): ppt/notesSlides/notesSlideN.xml. Mỗi trang ghi chú
// gắn với 1 slide qua file .rels (Target="../slides/slideM.xml"); không đọc được thì coi như slide N.
async function noteEntries(zip: JSZip): Promise<{ name: string; slideFileNo: number }[]> {
  const out: { name: string; slideFileNo: number }[] = [];
  for (const name of Object.keys(zip.files)) {
    const m = name.match(/^ppt\/notesSlides\/notesSlide(\d+)\.xml$/);
    if (!m) continue;
    let slideFileNo = Number(m[1]);
    const rels = zip.file(`ppt/notesSlides/_rels/notesSlide${m[1]}.xml.rels`);
    if (rels) {
      const t = (await rels.async("string")).match(/Target="\.\.\/slides\/slide(\d+)\.xml"/);
      if (t) slideFileNo = Number(t[1]);
    }
    out.push({ name, slideFileNo });
  }
  return out;
}

// Quét file mẫu: danh sách mã (theo thứ tự xuất hiện) + số slide.
export async function scanPptx(buffer: Buffer): Promise<{ slide_count: number; codes: ScannedCode[] }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error("File không đọc được — hãy tải lên file .pptx hợp lệ.");
  }
  const slides = slideEntries(zip);
  if (slides.length === 0) throw new Error("Không tìm thấy slide nào — hãy tải lên file .pptx hợp lệ.");
  const codes = new Map<string, ScannedCode>();
  // Quét slide trước, rồi tới ghi chú thuyết trình (mã trong Notes tính theo số thứ tự slide chứa nó).
  const slideIndex = new Map(slides.map((s, i) => [s.no, i + 1]));
  const parts = [
    ...slides.map((s, i) => ({ name: s.name, slideNo: i + 1 })),
    ...(await noteEntries(zip)).map((n) => ({ name: n.name, slideNo: slideIndex.get(n.slideFileNo) ?? n.slideFileNo })),
  ];
  for (const part of parts) {
    const xml = normalizeXml(await zip.file(part.name)!.async("string"));
    for (const p of xml.match(PARA_RE) ?? []) {
      const text = paragraphText(p);
      for (const m of text.matchAll(TOKEN_RE)) {
        const code = nfc(m[1]);
        const cur = codes.get(code) ?? { code, slide_no: part.slideNo, has_row_tokens: false };
        if (m[2]) cur.has_row_tokens = true;
        codes.set(code, cur);
      }
    }
  }
  return { slide_count: slides.length, codes: [...codes.values()] };
}

export type FillItem = Record<string, string>;
export interface FillImage {
  data: Buffer;
  ext: "png" | "jpg";
  caption?: string;
  name?: string;
}

// Kích thước điểm ảnh (rộng, cao) của PNG/JPEG để co ảnh vừa khung mà giữ tỉ lệ.
function imageSize(data: Buffer, ext: string): { w: number; h: number } | null {
  try {
    if (ext === "png" && data.length > 24) return { w: data.readUInt32BE(16), h: data.readUInt32BE(20) };
    if (ext === "jpg") {
      let i = 2;
      while (i + 9 < data.length) {
        if (data[i] !== 0xff) { i++; continue; }
        const marker = data[i + 1];
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { h: data.readUInt16BE(i + 5), w: data.readUInt16BE(i + 7) };
        i += 2 + data.readUInt16BE(i + 2);
      }
    }
  } catch {
    /* kích thước không đọc được -> dùng nguyên khung */
  }
  return null;
}

const SP_RE = /<p:sp(?:\s[^>]*)?>[\s\S]*?<\/p:sp>/g;
const EMU_PT = 12700;
const CAPTION_H = 28 * EMU_PT; // chỗ dành cho dòng chú thích dưới ảnh
export interface FillData {
  // code -> giá trị: chuỗi (tự điền/đoạn văn), mảng chuỗi (danh sách), mảng object (bảng chỉ tiêu)
  [code: string]: {
    kind: "auto" | "paragraph" | "list" | "table" | "image" | "mixed";
    blocks?: MixedBlock[]; // kind "mixed": các khối nội dung theo thứ tự
    text?: string;
    items?: string[];
    rows?: FillItem[];
    image?: FillImage | null; // kind "image": ảnh (1 ảnh/khung) + chú thích tuỳ chọn; null = chưa có ảnh -> xoá khung
  };
}

function replaceTokens(text: string, scalar: (code: string, sub?: string) => string): string {
  return text.replace(TOKEN_RE, (_, code: string, sub?: string) => scalar(nfc(code), sub));
}

// Điền dữ liệu vào file mẫu. Mã không có dữ liệu -> thay bằng chuỗi rỗng.
export async function fillPptx(buffer: Buffer, data: FillData, comments: SlideComment[] = [], fit?: Map<string, Map<string, number>>, mixed?: Map<string, Map<string, MixedLayout>>): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  let imageCounter = 0;
  // Điền cả slide lẫn ghi chú thuyết trình (Notes).
  const targets = [...slideEntries(zip), ...(await noteEntries(zip)).map((n) => ({ name: n.name, no: n.slideFileNo }))];
  for (const s of targets) {
    let xml = normalizeXml(await zip.file(s.name)!.async("string"));

    // 1) Hàng bảng có mã dạng {{ma.cot}} -> nhân bản theo số chỉ tiêu.
    xml = xml.replace(ROW_RE, (row) => {
      const tokens = [...paragraphsText(row).matchAll(TOKEN_RE)].filter((m) => m[2]);
      if (tokens.length === 0) return row;
      const code = nfc(tokens[0][1]);
      const rows = data[code]?.rows ?? [];
      const make = (item: FillItem | null) =>
        row.replace(PARA_RE, (p) => {
          const text = paragraphText(p);
          if (!text.includes("{{")) return p;
          const out = replaceTokens(text, (c, sub) => (c === code && sub && item ? item[sub] ?? "" : ""));
          return setParagraphText(p, out);
        });
      return rows.length ? rows.map(make).join("") : make(null);
    });

    // 1b) Khung chữ chứa mã ảnh -> thay cả khung bằng ảnh (co vừa khung, giữ tỉ lệ) + chú thích dưới ảnh.
    const pending: { rid: string; path: string; bytes: Buffer }[] = [];
    xml = xml.replace(SP_RE, (sp) => {
      const tok = [...paragraphsText(sp).matchAll(TOKEN_RE)].filter((m) => !m[2]).map((m) => nfc(m[1])).find((c) => data[c]?.kind === "image");
      if (!tok) return sp;
      const img = data[tok].image;
      if (!img) return ""; // chưa có ảnh: bỏ khung chữ chứa mã
      const box = sp.match(/<a:off x="(-?\d+)" y="(-?\d+)"\s*\/>\s*<a:ext cx="(\d+)" cy="(\d+)"\s*\/>/);
      let [bx, by, bw, bh] = box ? box.slice(1).map(Number) : [914400, 1371600, 6858000, 3429000];
      const capH = img.caption ? Math.min(CAPTION_H, Math.floor(bh / 3)) : 0;
      const areaH = bh - capH;
      const dim = imageSize(img.data, img.ext);
      let w = bw;
      let h = areaH;
      if (dim && dim.w > 0 && dim.h > 0) {
        const scale = Math.min(bw / dim.w, areaH / dim.h);
        w = Math.round(dim.w * scale);
        h = Math.round(dim.h * scale);
      }
      const x = bx + Math.floor((bw - w) / 2);
      const y = by + Math.floor((areaH - h) / 2);
      const rid = `rIdRptImg${++imageCounter}`;
      const path = `ppt/media/report_image${imageCounter}.${img.ext}`;
      pending.push({ rid, path, bytes: img.data });
      const id = 9000 + imageCounter * 2;
      const pic = `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Ảnh ${esc(tok)}" descr="${esc(img.caption || img.name || tok)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
      const cap = img.caption
        ? `<p:sp><p:nvSpPr><p:cNvPr id="${id + 1}" name="Chú thích ${esc(tok)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${bx}" y="${by + areaH}"/><a:ext cx="${bw}" cy="${capH}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="vi-VN" sz="1200" i="1" dirty="0"/><a:t>${esc(img.caption)}</a:t></a:r></a:p></p:txBody></p:sp>`
        : "";
      return pic + cap;
    });
    if (pending.length && /^ppt\/slides\/slide\d+\.xml$/.test(s.name)) await attachImages(zip, s.name, pending);

    // 1c) "Nội dung hỗn hợp": thay cả khung chữ chứa mã bằng các khung chữ + bảng PowerPoint đã dàn trang ở bản xem trước
    //     (giữ font/màu của chữ mẫu). Khung có mã hỗn hợp mà không có dàn trang (thiếu dữ liệu) -> bỏ khung.
    const mm = mixed?.get(s.name);
    let mixedId = 7000;
    xml = xml.replace(SP_RE, (sp) => {
      const tok = [...paragraphsText(sp).matchAll(TOKEN_RE)].filter((m) => !m[2]).map((m) => nfc(m[1])).find((c) => data[c]?.kind === "mixed");
      if (!tok) return sp;
      const id = sp.match(/<p:cNvPr\b[^>]*\bid="(\d+)"/)?.[1];
      const layout = id ? mm?.get(id) : undefined;
      if (!layout) return "";
      const baseRPr = sp.match(/<a:r>\s*(<a:rPr\b[^>]*\/>|<a:rPr\b[\s\S]*?<\/a:rPr>)/)?.[1] ?? "";
      const out = mixedToXml(layout, baseRPr, mixedId);
      mixedId += 50;
      return out;
    });

    // 2) Đoạn văn có mã {{ma}} (không có phần .cot).
    xml = xml.replace(PARA_RE, (p) => {
      const text = paragraphText(p);
      const m = [...text.matchAll(TOKEN_RE)].filter((x) => !x[2]);
      if (m.length === 0) {
        // còn mã dạng {{ma.cot}} ngoài hàng bảng -> xoá trắng
        return text.includes("{{") ? setParagraphText(p, replaceTokens(text, () => "")) : p;
      }
      const code = nfc(m[0][1]);
      const d = data[code];
      if (!d) return setParagraphText(p, replaceTokens(text, () => ""));
      if (d.kind === "auto" || d.kind === "paragraph") {
        const lines = (d.text ?? "").split(/\r?\n/);
        return lines.map((line) => setParagraphRich(p, replaceTokens(text, (c, sub) => (c === code && !sub ? line : "")))).join("");
      }
      const lines =
        d.kind === "list"
          ? d.items ?? []
          : (d.rows ?? []).map((r) => `${r.ten}: ${r.thuc_hien || "—"}${r.don_vi ? " " + r.don_vi : ""} / KH ${r.ke_hoach || "—"}${r.ty_le ? ` (${r.ty_le})` : ""}`);
      if (lines.length === 0) return setParagraphText(p, replaceTokens(text, () => ""));
      return lines.map((line) => setParagraphRich(p, replaceTokens(text, (c, sub) => (c === code && !sub ? line : "")))).join("");
    });

    // 3) Co chữ cho vừa khung (tỉ lệ tính sẵn ở bản xem trước) -> <a:normAutofit fontScale>, giống "Shrink text on overflow".
    const fm = fit?.get(s.name);
    if (fm?.size) xml = xml.replace(SP_RE, (sp) => {
      const id = sp.match(/<p:cNvPr\b[^>]*\bid="(\d+)"/)?.[1];
      const sc = id ? fm.get(id) : undefined;
      return sc ? applyFontScale(sp, sc) : sp;
    });

    zip.file(s.name, xml);
  }
  if (comments.length) await addSlideComments(zip, comments);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export interface SlideComment {
  slide_no: number; // số thứ tự slide (1-based, theo thứ tự quét mã)
  author: string;
  date: Date;
  text: string;
}

// Ghi file ảnh vào ppt/media, nối vào .rels của slide và khai báo kiểu file ảnh trong [Content_Types].xml.
async function attachImages(zip: JSZip, slidePath: string, imgs: { rid: string; path: string; bytes: Buffer }[]): Promise<void> {
  const relsPath = slidePath.replace("ppt/slides/", "ppt/slides/_rels/") + ".rels";
  let rels = (await zip.file(relsPath)?.async("string")) ?? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
  let ct = (await zip.file("[Content_Types].xml")?.async("string")) ?? "";
  for (const img of imgs) {
    zip.file(img.path, img.bytes);
    rels = rels.replace("</Relationships>", `<Relationship Id="${img.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${img.path.split("/").pop()}"/></Relationships>`);
    const ext = img.path.split(".").pop()!;
    if (!new RegExp(`<Default[^>]*Extension="${ext}"`, "i").test(ct)) {
      ct = ct.replace(/<Types[^>]*>/, (m) => `${m}<Default Extension="${ext}" ContentType="${ext === "png" ? "image/png" : "image/jpeg"}"/>`);
    }
  }
  zip.file(relsPath, rels);
  if (ct) zip.file("[Content_Types].xml", ct);
}

const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(-2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "GY";

// Ghi góp ý vào phần Comment của từng slide (định dạng comment kinh điển của PowerPoint:
// ppt/commentAuthors.xml + ppt/comments/commentN.xml, nối qua .rels và [Content_Types].xml).
async function addSlideComments(zip: JSZip, comments: SlideComment[]): Promise<void> {
  const slides = slideEntries(zip);
  const ctFile = zip.file("[Content_Types].xml");
  let ct = ctFile ? await ctFile.async("string") : "";
  const addOverride = (part: string, type: string) => {
    if (!ct.includes(`PartName="${part}"`)) ct = ct.replace("</Types>", `<Override PartName="${part}" ContentType="${type}"/></Types>`);
  };

  // Tác giả: dùng lại commentAuthors.xml nếu mẫu đã có.
  const authorsPath = "ppt/commentAuthors.xml";
  const authors: { id: number; name: string; initials: string; lastIdx: number }[] = [];
  const old = zip.file(authorsPath);
  if (old) {
    for (const m of (await old.async("string")).matchAll(/<p:cmAuthor\b([^>]*)\/?>/g)) {
      const a = m[1];
      authors.push({
        id: Number(a.match(/\bid="(\d+)"/)?.[1] ?? 0),
        name: unesc(a.match(/\bname="([^"]*)"/)?.[1] ?? ""),
        initials: a.match(/\binitials="([^"]*)"/)?.[1] ?? "",
        lastIdx: Number(a.match(/\blastIdx="(\d+)"/)?.[1] ?? 0),
      });
    }
  }
  const authorOf = (name: string) => {
    let a = authors.find((x) => x.name === name);
    if (!a) {
      a = { id: authors.reduce((mx, x) => Math.max(mx, x.id), -1) + 1, name, initials: initialsOf(name), lastIdx: 0 };
      authors.push(a);
    }
    return a;
  };

  const bySlide = new Map<number, SlideComment[]>();
  for (const c of comments) bySlide.set(c.slide_no, [...(bySlide.get(c.slide_no) ?? []), c]);
  let fileCounter = Object.keys(zip.files).filter((n) => /^ppt\/comments\/comment\d+\.xml$/.test(n)).length;

  for (const [slideNo, list] of bySlide) {
    const slide = slides[slideNo - 1];
    if (!slide) continue;
    const relsPath = `ppt/slides/_rels/slide${slide.no}.xml.rels`;
    let rels = (await zip.file(relsPath)?.async("string")) ?? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
    const existing = rels.match(/<Relationship\b[^>]*Type="[^"]*\/comments"[^>]*>/)?.[0];
    let commentPath: string;
    let cms = "";
    let existingXml: string | null = null;
    if (existing) {
      const target = existing.match(/Target="([^"]*)"/)![1];
      commentPath = "ppt/" + target.replace(/^\.\.\//, "");
      existingXml = (await zip.file(commentPath)?.async("string")) ?? null;
    } else {
      commentPath = `ppt/comments/comment${++fileCounter}.xml`;
      const ids = [...rels.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]));
      const rid = `rId${(ids.length ? Math.max(...ids) : 0) + 1}`;
      rels = rels.replace("</Relationships>", `<Relationship Id="${rid}" Type="${REL_NS}/comments" Target="../comments/${commentPath.split("/").pop()}"/></Relationships>`);
      zip.file(relsPath, rels);
    }
    list.forEach((c, k) => {
      const a = authorOf(c.author);
      a.lastIdx += 1;
      cms += `<p:cm authorId="${a.id}" dt="${c.date.toISOString().replace("Z", "")}" idx="${a.lastIdx}"><p:pos x="${10 + (k % 5) * 40}" y="${10 + k * 40}"/><p:text>${esc(c.text)}</p:text></p:cm>`;
    });
    const xml = existingXml
      ? existingXml.replace("</p:cmLst>", `${cms}</p:cmLst>`)
      : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:cmLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL_NS}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">${cms}</p:cmLst>`;
    zip.file(commentPath, xml);
    addOverride("/" + commentPath, "application/vnd.openxmlformats-officedocument.presentationml.comments+xml");
  }

  zip.file(
    authorsPath,
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:cmAuthorLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL_NS}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">${authors
      .map((a) => `<p:cmAuthor id="${a.id}" name="${esc(a.name)}" initials="${esc(a.initials)}" lastIdx="${a.lastIdx}" clrIdx="${a.id % 8}"/>`)
      .join("")}</p:cmAuthorLst>`,
  );
  addOverride("/" + authorsPath, "application/vnd.openxmlformats-officedocument.presentationml.commentAuthors+xml");
  zip.file("[Content_Types].xml", ct);

  // presentation.xml.rels: quan hệ tới commentAuthors.xml.
  const presRelsPath = "ppt/_rels/presentation.xml.rels";
  const presRels = await zip.file(presRelsPath)?.async("string");
  if (presRels && !presRels.includes("/commentAuthors")) {
    const ids = [...presRels.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]));
    zip.file(presRelsPath, presRels.replace("</Relationships>", `<Relationship Id="rId${(ids.length ? Math.max(...ids) : 0) + 1}" Type="${REL_NS}/commentAuthors" Target="commentAuthors.xml"/></Relationships>`));
  }
}

function paragraphsText(xml: string): string {
  return (xml.match(PARA_RE) ?? []).map(paragraphText).join("\n");
}

// Bật chữ đậm cho 1 run (thêm/sửa thuộc tính b của a:rPr).
function boldRun(run: string): string {
  if (/<a:rPr\b/.test(run)) {
    return /<a:rPr\b[^>]*\bb="/.test(run) ? run.replace(/(<a:rPr\b[^>]*?)\bb="[^"]*"/, '$1b="1"') : run.replace(/<a:rPr\b/, '<a:rPr b="1"');
  }
  return run.replace(/(<a:r(?:\s[^>]*)?>)/, '$1<a:rPr b="1"/>');
}

// Văn bản có đánh dấu **chữ đậm** (VD "**Phân tích DL:** Hoàn thành 03 Dashboard") -> tách thành nhiều run,
// phần trong ** ** in đậm, còn lại giữ định dạng của run mẫu. Không có dấu ** thì như setParagraphText.
function setParagraphRich(p: string, text: string): string {
  if (!/\*\*.+?\*\*/.test(text) && !text.includes("\n")) return setParagraphText(p, text);
  const runs = p.match(RUN_RE);
  if (!runs || runs.length === 0) return p;
  const base = runs[0];
  // rPr của run mẫu dùng cho thẻ ngắt dòng để giữ cỡ chữ. Phải lấy ĐÚNG cả thẻ:
  // rPr thường có con (solidFill, latin...) — chặn dừng ở "/>" đầu tiên trong con
  // sẽ làm rPr bị cắt cụt, thẻ <a:br> thiếu "</a:rPr>" -> XML hỏng, PowerPoint repair.
  const rPr = base.match(/<a:rPr\b[^>]*\/>|<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>/)?.[0] ?? "";
  const brTag = rPr ? `<a:br>${rPr}</a:br>` : "<a:br/>";
  const parts: string[] = [];
  text.split(/\r?\n/).forEach((line, li) => {
    if (li > 0) parts.push(brTag);
    let last = 0;
    for (const m of line.matchAll(/\*\*(.+?)\*\*/g)) {
      if (m.index! > last) parts.push(setRunText(base, line.slice(last, m.index)));
      parts.push(boldRun(setRunText(base, m[1])));
      last = m.index! + m[0].length;
    }
    if (last < line.length || line.length === 0) parts.push(setRunText(base, line.slice(last)));
  });
  let first = true;
  return p.replace(RUN_RE, () => {
    if (first) {
      first = false;
      return parts.join("");
    }
    return "";
  });
}

// Đặt văn bản cho đoạn văn: dùng run đầu (đã gộp), bỏ các run còn lại.
function setParagraphText(p: string, text: string): string {
  const runs = p.match(RUN_RE);
  if (!runs || runs.length === 0) return p;
  let first = true;
  return p.replace(RUN_RE, (run) => {
    if (first) {
      first = false;
      return setRunText(run, text);
    }
    return "";
  });
}

// Đặt <a:normAutofit fontScale="…" lnSpcReduction="…"/> cho khung chữ (thay noAutofit/normAutofit cũ).
function applyFontScale(sp: string, scale: number): string {
  const fs = Math.round(scale * 100000);
  const lnRed = scale < 0.85 ? ' lnSpcReduction="10000"' : "";
  const auto = `<a:normAutofit fontScale="${fs}"${lnRed}/>`;
  return sp.replace(/<a:bodyPr\b([^>]*?)(\/?)>([\s\S]*?<\/a:bodyPr>)?/, (m, attrs: string, selfClose: string, rest?: string) => {
    if (selfClose === "/") return `<a:bodyPr${attrs}>${auto}</a:bodyPr>`;
    const inner = (rest ?? "</a:bodyPr>").replace(/<a:(noAutofit|normAutofit|spAutoFit)\b[^>]*?(\/>|>[\s\S]*?<\/a:\1>)/g, "");
    // Đúng thứ tự schema: prstTxWarp (nếu có) đứng trước phần autofit.
    const body = inner.replace(/<\/a:bodyPr>$/, "");
    const warp = body.match(/^\s*<a:prstTxWarp\b[\s\S]*?(?:\/>|<\/a:prstTxWarp>)/)?.[0] ?? "";
    return `<a:bodyPr${attrs}>${warp}${auto}${body.slice(warp.length)}</a:bodyPr>`;
  });
}
