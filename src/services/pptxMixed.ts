// "Nội dung hỗn hợp": một đầu mục gồm nhiều khối nối tiếp — đoạn văn, danh sách, bảng tự do (cột tự đặt, tiêu đề
// 2 tầng, dòng Tổng). Khối nào cũng đặt trong vùng của khung chữ {{mã}} trong file mẫu.
// Module này DÀN TRANG một lần (vị trí, cỡ chữ, độ rộng cột, chiều cao dòng, co chữ cho vừa vùng) để bản xem trước
// và file xuất dùng CHUNG kết quả -> hai bên giống nhau; rồi sinh XML PowerPoint (khung chữ + bảng thật) từ đó.
import { lineCount, MIN_FIT_SCALE } from "./pptxFit.js";

export interface MixedBlock {
  id: string;
  type: "text" | "list" | "table";
  text?: string;
  style?: "bullet" | "check" | "number" | "dash";
  groups?: string[];
  columns?: string[];
  rows?: string[][];
  total?: boolean;
}

export interface MRun { t: string; b?: boolean }
export interface MPara { runs: MRun[]; bullet?: string; num?: number }
export interface MText { type: "text"; x: number; y: number; w: number; h: number; paras: MPara[]; indent: number }
export interface MCell { runs: MRun[]; span?: number; rowSpan?: number; hMerge?: boolean; vMerge?: boolean; bold?: boolean }
export interface MTable { type: "table"; x: number; y: number; w: number; h: number; cols: number[]; rows: { h: number; cells: MCell[] }[] }
export interface MixedLayout { code: string; sz: number; scale: number; overflow: boolean; parts: (MText | MTable)[] }

const EMU = 12700; // EMU / pt
// Ước lượng THẬN TRỌNG (đo chữ với bề rộng hẹp hơn thực tế + giãn dòng rộng hơn) -> khung dàn ra luôn cao hơn hoặc
// bằng chữ thật trong PowerPoint/trình duyệt => khối sau không bao giờ đè lên khối trước.
const SAFE_W = 0.9;
const LINE_H = 1.25;
// Nội dung hỗn hợp được co tối đa xuống 40% (thấp hơn khung chữ thường) để KHÔNG mất chữ; dưới 55% vẫn báo để rút gọn.
export const MIXED_MIN_SCALE = 0.4;
const BULLET: Record<string, string> = { bullet: "•", check: "✓", dash: "-" };

// **đậm** -> runs
export function richRuns(text: string, bold = false): MRun[] {
  const out: MRun[] = [];
  let last = 0;
  for (const m of text.matchAll(/\*\*(.+?)\*\*/g)) {
    if (m.index! > last) out.push({ t: text.slice(last, m.index), b: bold || undefined });
    out.push({ t: m[1], b: true });
    last = m.index! + m[0].length;
  }
  if (last < text.length || !out.length) out.push({ t: text.slice(last), b: bold || undefined });
  return out;
}
const plain = (runs: MRun[]) => runs.map((r) => r.t).join("");
const anyBold = (runs: MRun[]) => runs.some((r) => r.b);

function blockParas(b: MixedBlock): MPara[] {
  const lines = String(b.text ?? "").split(/\r?\n/);
  if (b.type === "text") return lines.map((l) => ({ runs: richRuns(l) }));
  let n = 0;
  return lines
    .filter((l) => l.trim())
    .map((l) => (b.style === "number" ? { runs: richRuns(l.trim()), num: ++n } : { runs: richRuns(l.trim()), bullet: BULLET[b.style ?? "bullet"] ?? "•" }));
}

// Độ rộng cột theo độ dài chữ lớn nhất của cột (tối thiểu 4, tối đa 40 ký tự), chia theo tỉ lệ bề rộng vùng.
function columnWidths(b: MixedBlock, totalW: number): number[] {
  const cols = b.columns ?? [];
  const weights = cols.map((c, i) => {
    const lens = [c, ...(b.rows ?? []).map((r) => r[i] ?? "")].map((t) => t.replace(/\*\*/g, "").length);
    return Math.min(40, Math.max(4, ...lens));
  });
  const sum = weights.reduce((a, x) => a + x, 0) || 1;
  const ws = weights.map((x) => Math.floor((x / sum) * totalW));
  ws[ws.length - 1] += totalW - ws.reduce((a, x) => a + x, 0);
  return ws;
}

function layoutTable(b: MixedBlock, x: number, y: number, w: number, sz: number): MTable {
  const cols = columnWidths(b, w);
  const n = cols.length;
  const pad = 3.6; // pt (lề ô trên + dưới, mỗi bên 1,8pt)
  const lineH = sz * LINE_H;
  const cellH = (texts: string[], spans: number[], bold: boolean) => {
    let maxLines = 1;
    let ci = 0;
    texts.forEach((t, k) => {
      const wpt = cols.slice(ci, ci + spans[k]).reduce((a, v) => a + v, 0) / EMU - 7.2;
      const wSafe = wpt * SAFE_W;
      ci += spans[k];
      maxLines = Math.max(maxLines, lineCount({ text: t.replace(/\*\*/g, ""), sz, bold }, 1, wSafe));
    });
    return Math.round((maxLines * lineH + pad * 2) * EMU);
  };
  const rows: { h: number; cells: MCell[] }[] = [];
  const groups = b.groups && b.groups.some((g) => g.trim()) ? b.groups : null;
  if (groups) {
    // Tầng trên: cột kề nhau cùng chữ -> gộp ngang; cột không có nhóm -> tiêu đề cột gộp dọc 2 tầng.
    const top: MCell[] = [];
    const bottom: MCell[] = [];
    for (let i = 0; i < n; ) {
      const g = (groups[i] ?? "").trim();
      if (!g) {
        top.push({ runs: richRuns(b.columns![i] ?? "", true), rowSpan: 2, bold: true });
        bottom.push({ runs: [], vMerge: true });
        i++;
        continue;
      }
      let j = i + 1;
      while (j < n && (groups[j] ?? "").trim() === g) j++;
      top.push({ runs: richRuns(g, true), span: j - i, bold: true });
      for (let k = i + 1; k < j; k++) top.push({ runs: [], hMerge: true });
      for (let k = i; k < j; k++) bottom.push({ runs: richRuns(b.columns![k] ?? "", true), bold: true });
      i = j;
    }
    rows.push({ h: cellH(top.filter((c) => !c.hMerge).map((c) => plain(c.runs)), top.filter((c) => !c.hMerge).map((c) => c.span ?? 1), true), cells: top });
    rows.push({ h: cellH(bottom.map((c) => plain(c.runs)), bottom.map(() => 1), true), cells: bottom });
  } else {
    const head = (b.columns ?? []).map((c) => ({ runs: richRuns(c, true), bold: true }));
    rows.push({ h: cellH(head.map((c) => plain(c.runs)), head.map(() => 1), true), cells: head });
  }
  const data = b.rows ?? [];
  data.forEach((r, ri) => {
    const bold = !!b.total && ri === data.length - 1;
    const cells = Array.from({ length: n }, (_, i) => ({ runs: richRuns(r[i] ?? "", bold), bold }));
    rows.push({ h: cellH(cells.map((c) => plain(c.runs)), cells.map(() => 1), bold), cells });
  });
  return { type: "table", x, y, w, h: rows.reduce((a, r) => a + r.h, 0), cols, rows };
}

function layoutText(paras: MPara[], x: number, y: number, w: number, sz: number): MText {
  const indent = paras.some((p) => p.bullet || p.num) ? sz * 1.1 : 0;
  const availPt = (w / EMU) * SAFE_W;
  const lines = paras.reduce(
    (a, p) => a + lineCount({ text: plain(p.runs) || " ", sz, bold: anyBold(p.runs), indentPt: indent }, 1, availPt),
    0,
  );
  return { type: "text", x, y, w, h: Math.round(lines * sz * LINE_H * EMU), paras, indent: Math.round(indent * EMU) };
}

// Dàn các khối trong vùng (EMU) với cỡ chữ gốc `baseSz` (pt): thử co dần từ 100% xuống MIN_FIT_SCALE cho tới khi vừa.
export function layoutMixed(code: string, blocks: MixedBlock[], box: { x: number; y: number; w: number; h: number }, baseSz: number): MixedLayout {
  const usable = blocks.filter((b) => (b.type === "table" ? (b.columns ?? []).length > 0 : (b.text ?? "").trim()));
  const build = (s: number) => {
    const sz = baseSz * s;
    const gap = Math.round(sz * 0.45 * EMU);
    const parts: (MText | MTable)[] = [];
    let y = box.y;
    usable.forEach((b, i) => {
      if (i > 0) y += gap;
      const part = b.type === "table" ? layoutTable(b, box.x, y, box.w, sz * 0.92) : layoutText(blockParas(b), box.x, y, box.w, sz);
      parts.push(part);
      y += part.h;
    });
    return { parts, bottom: y };
  };
  // overflow = co dưới mức dễ đọc (55%) hoặc co tối đa vẫn không vừa -> bản xem trước cảnh báo rút gọn nội dung.
  for (let s = 1; s >= MIXED_MIN_SCALE - 1e-9; s -= 0.025) {
    const r = build(s);
    if (r.bottom - box.y <= box.h) return { code, sz: baseSz, scale: Math.round(s * 1000) / 1000, overflow: s < MIN_FIT_SCALE - 1e-9, parts: r.parts };
  }
  return { code, sz: baseSz, scale: MIXED_MIN_SCALE, overflow: true, parts: build(MIXED_MIN_SCALE).parts };
}

// ---------------------------------------------------------------- XML PowerPoint
// Loại ký tự điều khiển không hợp lệ trong XML 1.0 (dán từ Word/Excel hay dính).
const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

// rPr của run mẫu (giữ font, màu của file mẫu) với cỡ chữ + đậm mới.
function rPr(base: string, szPt: number, bold: boolean): string {
  const sz = Math.max(100, Math.round(szPt * 100));
  let r = base || '<a:rPr lang="vi-VN"/>';
  r = r.replace(/<a:rPr\b/, "<a:rPr").replace(/\s(sz|b|dirty|smtClean)="[^"]*"/g, "");
  return r.replace(/^<a:rPr/, `<a:rPr sz="${sz}" b="${bold ? 1 : 0}"`);
}
const runsXml = (runs: MRun[], base: string, szPt: number, bold = false) =>
  runs.filter((r) => r.t).map((r) => `<a:r>${rPr(base, szPt, bold || !!r.b)}<a:t>${esc(r.t)}</a:t></a:r>`).join("");

export function mixedToXml(layout: MixedLayout, baseRPr: string, idStart: number): string {
  const s = layout.scale;
  const sz = layout.sz * s;
  let id = idStart;
  return layout.parts
    .map((part) => {
      if (part.type === "text") {
        const paras = part.paras
          .map((p) => {
            const lead = p.num || p.bullet;
            const ppr = lead
              ? `<a:pPr marL="${part.indent}" indent="-${part.indent}"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef>${p.num ? '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>' : `<a:buFont typeface="Arial"/><a:buChar char="${esc(p.bullet!)}"/>`}</a:pPr>`
              : '<a:pPr marL="0" indent="0"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:buNone/></a:pPr>';
            const body = runsXml(p.runs, baseRPr, sz);
            return `<a:p>${ppr}${body || `<a:endParaRPr sz="${Math.round(sz * 100)}"/>`}</a:p>`;
          })
          .join("");
        return `<p:sp><p:nvSpPr><p:cNvPr id="${id++}" name="${esc(layout.code)} – chữ"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${part.x}" y="${part.y}"/><a:ext cx="${part.w}" cy="${Math.max(part.h, 12700)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`;
      }
      const tsz = sz * 0.92;
      const line = (tag: string) => `<a:${tag} w="9525"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:${tag}>`;
      const cells = (cs: MCell[]) =>
        cs
          // Ô hMerge (phần thừa của ô gridSpan phía trước) phải BỎ hẳn khỏi hàng XML —
          // giữ lại làm tổng số ô vượt gridCols -> PowerPoint coi file hỏng, "repair" xoá trắng slide.
          .filter((c) => !c.hMerge)
          .map((c) => {
            const attrs = `${c.span ? ` gridSpan="${c.span}"` : ""}${c.rowSpan ? ` rowSpan="${c.rowSpan}"` : ""}${c.vMerge ? ' vMerge="1"' : ""}`;
            const body = runsXml(c.runs, baseRPr, tsz, !!c.bold);
            return `<a:tc${attrs}><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="ctr"/>${body || `<a:endParaRPr sz="${Math.round(tsz * 100)}"/>`}</a:p></a:txBody><a:tcPr marL="45720" marR="45720" marT="22860" marB="22860" anchor="ctr">${line("lnL")}${line("lnR")}${line("lnT")}${line("lnB")}<a:noFill/></a:tcPr></a:tc>`;
          })
          .join("");
      return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id++}" name="${esc(layout.code)} – bảng"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${part.x}" y="${part.y}"/><a:ext cx="${part.w}" cy="${part.h}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>${part.cols.map((w) => `<a:gridCol w="${w}"/>`).join("")}</a:tblGrid>${part.rows.map((r) => `<a:tr h="${r.h}">${cells(r.cells)}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    })
    .join("");
}

export const EMU_PER_PT = EMU;
