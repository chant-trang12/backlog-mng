// Ước lượng mức co chữ để nội dung vừa khung (giống "Shrink text on overflow" của PowerPoint).
// Dùng CHUNG cho bản xem trước và file xuất -> 2 bên co cùng một tỉ lệ. Ước lượng theo độ rộng ký tự trung bình
// của font sans-serif (Arial/Calibri…), có xét gạch đầu dòng, thụt lề, giãn dòng và chữ đậm.

export const MIN_FIT_SCALE = 0.55; // không co nhỏ hơn 55% cỡ gốc (dưới mức này chữ khó đọc -> báo "tràn khung" để rút gọn nội dung)

export interface FitPara {
  text: string;
  sz: number; // pt (cỡ chữ lớn nhất trong đoạn)
  bold?: boolean;
  indentPt?: number; // thụt lề trái (pt)
  line?: number; // hệ số giãn dòng (1 = đơn)
  bullet?: boolean;
}

const charW = (c: string): number => {
  if (c === " ") return 0.28;
  if (/[.,:;'!|il1]/.test(c)) return 0.28;
  if (/[A-ZĐÂĂÊÔƠƯ0-9MWmw]/.test(c.normalize("NFD")[0] ?? c)) return /[MWmw]/.test(c) ? 0.83 : 0.64;
  return 0.52;
};

function textWidth(text: string, sz: number, bold?: boolean): number {
  let w = 0;
  for (const c of text) w += charW(c);
  return w * sz * (bold ? 1.06 : 1);
}

// Số dòng sau khi ngắt theo từ trong bề rộng avail (pt).
export function lineCount(p: FitPara, scale: number, avail: number): number {
  const sz = p.sz * scale;
  const width = Math.max(10, avail - (p.indentPt ?? 0) - (p.bullet ? sz * 0.8 : 0));
  let lines = 0;
  for (const seg of (p.text || " ").split("\n")) {
    let cur = 0;
    let n = 1;
    for (const word of seg.split(/(\s+)/)) {
      if (!word) continue;
      const w = textWidth(word, sz, p.bold);
      if (cur + w > width && cur > 0 && !/^\s+$/.test(word)) {
        n++;
        cur = Math.min(w, width);
        // từ dài hơn cả dòng -> chiếm nhiều dòng
        if (w > width) n += Math.floor(w / width), (cur = w % width);
      } else cur += w;
    }
    lines += n;
  }
  return lines;
}

export function textHeight(paras: FitPara[], scale: number, availW: number): number {
  return paras.reduce((h, p) => h + lineCount(p, scale, availW) * p.sz * scale * 1.2 * (p.line ?? 1), 0);
}

// Trả tỉ lệ co (1 = không co). fits=false khi co tới MIN_FIT_SCALE vẫn không vừa.
export function fitScale(paras: FitPara[], availW: number, availH: number, start = 1): { scale: number; fits: boolean } {
  if (!paras.length || availW <= 0 || availH <= 0) return { scale: start, fits: true };
  for (let s = start; s >= MIN_FIT_SCALE - 1e-9; s -= 0.025) {
    if (textHeight(paras, s, availW) <= availH) return { scale: Math.round(s * 1000) / 1000, fits: true };
  }
  return { scale: MIN_FIT_SCALE, fits: false };
}
