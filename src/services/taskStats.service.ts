// Báo cáo - Thống kê > Nhiệm vụ: dashboard tổng hợp theo Tháng / Quý / Năm.
//
// Quy ước (đã chốt với người dùng):
// - Nhóm theo cột Tính chất (1 task có thể nhiều nhãn -> ĐẾM Ở MỌI NHÓM nó thuộc, tổng các nhóm có thể > tổng NV):
//   mỗi loại trong danh mục Tính chất là 1 nhóm (Kế hoạch = NVKH | Thường xuyên | Dự án; Phát sinh = NVPS | Đột xuất;
//   NVTT; Giao từ BGĐ; + loại thêm mới); không thuộc loại nào -> "Khác".
// - Quý/Năm: task "Chuyển sang tháng sau" chỉ đếm 1 lần — bỏ bản gốc nếu bản sao (moved_to_task_id) nằm trong
//   cùng kỳ, lấy trạng thái của bản mới nhất. Xem theo Tháng: giữ đúng như Backlog tháng đó.
// - "Không hoàn thành" = Chưa thực hiện + Đang thực hiện của các tháng ĐÃ KẾT THÚC; Hủy tách riêng.
// - Tỷ lệ hoàn thành = Hoàn thành / (Tổng − Hủy). Tỷ trọng phát sinh = Phát sinh / Tổng.
// - Đúng hạn / trễ hạn: so ngày hoàn thành (tasks.hoan_thanh_at — chỉ có từ khi bắt đầu ghi nhận) với Deadline.
import { db } from "../db/database.js";

export type StatsKy = "month" | "quarter" | "year";
// Nhóm Tính chất lấy theo DANH MỤC Tính chất (Cấu hình -> phan_loai_options): 4 loại gốc có khoá cố định (màu/nhãn ở
// giao diện), loại thêm mới có khoá "c<id>". Nhãn cũ quy về nhóm gốc (Thường xuyên/Dự án -> Kế hoạch, Đột xuất -> Phát
// sinh). Nhiệm vụ không thuộc loại nào trong danh mục -> "Khác".
export interface GroupDef { key: string; label: string; short: string; match: string[] }
const KNOWN: Record<string, { key: string; label: string; short: string; alias: string[] }> = {
  nvkh: { key: "kh", label: "Nhiệm vụ kế hoạch", short: "Kế hoạch", alias: ["thường xuyên", "dự án"] },
  nvps: { key: "ps", label: "Nhiệm vụ phát sinh", short: "Phát sinh", alias: ["đột xuất"] },
  nvtt: { key: "tt", label: "Nhiệm vụ trọng tâm (NVTT)", short: "NVTT", alias: [] },
  "nv được giao từ bgđ": { key: "bgd", label: "NV giao từ BGĐ", short: "Giao từ BGĐ", alias: [] },
};
export const KHAC: GroupDef = { key: "khac", label: "Khác (chưa phân loại)", short: "Khác", match: [] };
export function groupDefsFrom(options: { id: number; ten_phan_loai: string }[]): GroupDef[] {
  const defs: GroupDef[] = [];
  const seen = new Set<string>();
  for (const o of options) {
    const n = String(o.ten_phan_loai ?? "").normalize("NFC").toLowerCase().trim();
    if (!n || seen.has(n)) continue;
    seen.add(n);
    const k = KNOWN[n];
    defs.push(k ? { key: k.key, label: k.label, short: k.short, match: [n, ...k.alias] } : { key: `c${o.id}`, label: o.ten_phan_loai, short: o.ten_phan_loai, match: [n] });
  }
  // Danh mục thiếu loại gốc nào (bị xoá) -> vẫn giữ để nhãn cũ trên nhiệm vụ không rơi vào "Khác".
  for (const [n, k] of Object.entries(KNOWN)) if (!seen.has(n)) defs.push({ key: k.key, label: k.label, short: k.short, match: [n, ...k.alias] });
  const order = ["kh", "ps", "tt", "bgd"];
  return defs.sort((a, b) => (order.indexOf(a.key) + 1 || 99) - (order.indexOf(b.key) + 1 || 99));
}
export const DEFAULT_DEFS = groupDefsFrom([]);
let DEFS: GroupDef[] = DEFAULT_DEFS; // nhóm của lần tính hiện tại (buildStats chạy đồng bộ -> an toàn)
export type GroupKey = string;

export interface StatsTask {
  id: number;
  year: number;
  month: number;
  team: string | null;
  nhiem_vu: string;
  tinh_chat: string | null;
  tag: string | null;
  trang_thai: string;
  deadline: string | null;
  hoan_thanh_at: string | null;
  cpo_danh_gia: number | null;
  moved_to_task_id: number | null;
}

const nfc = (s: unknown) => String(s ?? "").normalize("NFC").toLowerCase();

export function groupsOf(tinhChat: string | null, defs: GroupDef[] = DEFS): GroupKey[] {
  const tags = nfc(tinhChat).split(",").map((x) => x.trim()).filter(Boolean);
  const g = defs.filter((d) => tags.some((t) => d.match.includes(t))).map((d) => d.key);
  if (!g.length) g.push("khac");
  return g;
}
const isTon = (t: StatsTask) => nfc(t.tinh_chat).includes("nhiệm vụ tồn");
type Status = "ht" | "dang" | "chua" | "huy";
export function statusOf(s: string): Status {
  const x = nfc(s);
  if (/hủy|huỷ|đóng|cancel/.test(x)) return "huy";
  if (x.includes("hoàn thành")) return "ht";
  if (x.includes("đang")) return "dang";
  return "chua";
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const ymKey = (y: number, m: number) => y * 12 + (m - 1);
const fromKey = (k: number) => ({ year: Math.floor(k / 12), month: (k % 12) + 1 });

export interface Range { from: number; to: number; label: string }
export function rangeOf(ky: StatsKy, year: number, value: number): Range {
  if (ky === "year") return { from: ymKey(year, 1), to: ymKey(year, 12), label: `Năm ${year}` };
  if (ky === "quarter") return { from: ymKey(year, (value - 1) * 3 + 1), to: ymKey(year, value * 3), label: `Quý ${value}/${year}` };
  return { from: ymKey(year, value), to: ymKey(year, value), label: `Tháng ${value}/${year}` };
}
export function prevRange(ky: StatsKy, year: number, value: number): Range {
  if (ky === "year") return rangeOf("year", year - 1, 0);
  if (ky === "quarter") return value === 1 ? rangeOf("quarter", year - 1, 4) : rangeOf("quarter", year, value - 1);
  return value === 1 ? rangeOf("month", year - 1, 12) : rangeOf("month", year, value - 1);
}

// Task trong kỳ (đã khử trùng lặp bản gốc/bản sao khi kỳ > 1 tháng).
export function inRange(all: StatsTask[], r: Range): StatsTask[] {
  const rows = all.filter((t) => {
    const k = ymKey(t.year, t.month);
    return k >= r.from && k <= r.to;
  });
  if (r.from === r.to) return rows;
  const ids = new Set(rows.map((t) => t.id));
  return rows.filter((t) => !(t.moved_to_task_id != null && ids.has(t.moved_to_task_id)));
}

export function summarize(rows: StatsTask[], today: Date) {
  const todayStr = ymd(today);
  const curKey = ymKey(today.getFullYear(), today.getMonth() + 1);
  const gl = rows.map((t) => groupsOf(t.tinh_chat));
  const by = (g: GroupKey) => gl.filter((x) => x.includes(g)).length;
  const groups = Object.fromEntries([...DEFS, KHAC].map((d) => [d.key, by(d.key)]));
  const st = rows.map((t) => statusOf(t.trang_thai));
  const count = (s: Status) => st.filter((x) => x === s).length;
  const total = rows.length;
  const huy = count("huy");
  const ht = count("ht");
  const ps = by("ps");
  let dungHan = 0, treHan = 0, chuaCoNgay = 0, quaHan = 0, khongHt = 0;
  rows.forEach((t, i) => {
    const s = st[i];
    const dl = t.deadline ? String(t.deadline).slice(0, 10) : null;
    if (s === "ht") {
      const done = t.hoan_thanh_at ? String(t.hoan_thanh_at).slice(0, 10) : null;
      if (!done || !dl) chuaCoNgay++;
      else if (done <= dl) dungHan++;
      else treHan++;
    }
    if ((s === "chua" || s === "dang") && dl && dl < todayStr) quaHan++;
    if ((s === "chua" || s === "dang") && ymKey(t.year, t.month) < curKey) khongHt++;
  });
  const scores = rows.map((t) => t.cpo_danh_gia).filter((x): x is number => x != null && Number.isFinite(Number(x))).map(Number);
  return {
    total,
    kh: by("kh"),
    ps,
    tt: by("tt"),
    bgd: by("bgd"),
    khac: by("khac"),
    groups, // số NV theo từng nhóm Tính chất của danh mục (kể cả loại thêm mới)
    ton: rows.filter(isTon).length,
    ty_trong_ps: total ? ps / total : 0,
    hoan_thanh: ht,
    dang: count("dang"),
    chua: count("chua"),
    huy,
    khong_hoan_thanh: khongHt,
    ty_le_ht: total - huy > 0 ? ht / (total - huy) : 0,
    qua_han: quaHan,
    dung_han: dungHan,
    tre_han: treHan,
    chua_co_ngay: chuaCoNgay,
    diem_tb: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
  };
}
export type Summary = ReturnType<typeof summarize>;

export function buildStats(all: StatsTask[], ky: StatsKy, year: number, value: number, today = new Date(), defs: GroupDef[] = DEFAULT_DEFS) {
  DEFS = defs;
  const GROUPS = [...defs, KHAC];
  const r = rangeOf(ky, year, value);
  const p = prevRange(ky, year, value);
  const rows = inRange(all, r);
  const summary = summarize(rows, today);
  const prev = summarize(inRange(all, p), today);

  const matrix = GROUPS.map((g) => {
    const rs = rows.filter((t) => groupsOf(t.tinh_chat).includes(g.key));
    const s = summarize(rs, today);
    return { key: g.key, label: g.label, total: s.total, hoan_thanh: s.hoan_thanh, dang: s.dang, chua: s.chua, huy: s.huy, qua_han: s.qua_han, ty_le_ht: s.ty_le_ht };
  }).filter((m) => m.key !== "khac" || m.total > 0);

  const teamNames = [...new Set(rows.map((t) => t.team || "(Không có team)"))];
  const teams = teamNames
    .map((name) => {
      const s = summarize(rows.filter((t) => (t.team || "(Không có team)") === name), today);
      return { team: name, ...s };
    })
    .sort((a, b) => b.total - a.total);

  // Xu hướng theo tháng: kỳ Tháng -> 12 tháng gần nhất; Quý/Năm -> từng tháng trong kỳ.
  const tFrom = ky === "month" ? r.to - 11 : r.from;
  const trend = [];
  for (let k = tFrom; k <= r.to; k++) {
    const { year: y, month: m } = fromKey(k);
    const monthRows = inRange(all, { from: k, to: k, label: "" });
    const s = summarize(monthRows, today);
    // Theo từng nhóm Tính chất trong tháng (biểu đồ đường Tính chất theo thời gian).
    const groups = Object.fromEntries(
      GROUPS.map((g) => {
        const gs = summarize(monthRows.filter((t) => groupsOf(t.tinh_chat).includes(g.key)), today);
        return [g.key, { total: gs.total, hoan_thanh: gs.hoan_thanh, ty_le_ht: gs.ty_le_ht, qua_han: gs.qua_han }];
      }),
    );
    trend.push({ label: `T${m}/${String(y).slice(2)}`, year: y, month: m, total: s.total, hoan_thanh: s.hoan_thanh, ps: s.ps, ty_trong_ps: s.ty_trong_ps, ty_le_ht: s.ty_le_ht, groups });
  }

  const tagCount = new Map<string, number>();
  rows.forEach((t) => String(t.tag ?? "").split(",").map((x) => x.trim()).filter(Boolean).forEach((x) => tagCount.set(x, (tagCount.get(x) ?? 0) + 1)));
  const tags = [...tagCount].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count);

  const todayStr = ymd(today);
  const list = rows.map((t) => {
    const s = statusOf(t.trang_thai);
    const dl = t.deadline ? String(t.deadline).slice(0, 10) : null;
    return {
      id: t.id,
      ky: `T${t.month}/${t.year}`,
      team: t.team,
      nhiem_vu: t.nhiem_vu,
      tinh_chat: t.tinh_chat,
      tag: t.tag,
      groups: groupsOf(t.tinh_chat),
      status: s,
      trang_thai: t.trang_thai,
      deadline: dl,
      hoan_thanh_at: t.hoan_thanh_at,
      qua_han: (s === "chua" || s === "dang") && !!dl && dl < todayStr,
      qua_han_ngay: (s === "chua" || s === "dang") && dl && dl < todayStr ? Math.round((Date.parse(todayStr) - Date.parse(dl)) / 86400000) : 0,
    };
  });

  const group_defs = GROUPS.map((g) => ({ key: g.key, label: g.label, short: g.short }));
  return { label: r.label, prev_label: p.label, summary, prev, matrix, teams, trend, tags, rows: list, group_defs };
}

// Đọc task của các tháng cần cho kỳ + kỳ trước + xu hướng (tối đa 24 tháng).
export async function loadStatsTasks(ky: StatsKy, year: number, value: number, departmentId: number | null, team?: string): Promise<StatsTask[]> {
  const r = rangeOf(ky, year, value);
  const p = prevRange(ky, year, value);
  const from = Math.min(p.from, ky === "month" ? r.to - 11 : r.from);
  const to = r.to;
  const q = db("tasks as t")
    .join("periods as p", "p.id", "t.period_id")
    .where({ "t.is_deleted": false, "p.is_deleted": false })
    .whereRaw("(p.year * 12 + p.month - 1) between ? and ?", [from, to])
    .select(
      "t.id", "p.year", "p.month", "t.team", "t.nhiem_vu", "t.tinh_chat", "t.tag", "t.trang_thai", "t.deadline",
      "t.hoan_thanh_at", "t.cpo_danh_gia", "t.moved_to_task_id",
    );
  if (departmentId != null) q.where("t.department_id", departmentId);
  if (team) q.where("t.team", team);
  const rows = await q;
  return rows.map((x: any) => ({ ...x, year: Number(x.year), month: Number(x.month), moved_to_task_id: x.moved_to_task_id == null ? null : Number(x.moved_to_task_id) }));
}

// Danh sách team có task trong năm (bộ lọc Team).
export async function listStatsTeams(year: number, departmentId: number | null): Promise<string[]> {
  const q = db("tasks as t")
    .join("periods as p", "p.id", "t.period_id")
    .where({ "t.is_deleted": false, "p.is_deleted": false, "p.year": year })
    .whereNotNull("t.team")
    .distinct("t.team");
  if (departmentId != null) q.where("t.department_id", departmentId);
  return (await q).map((r: any) => r.team).filter(Boolean).sort((a: string, b: string) => a.localeCompare(b));
}

// Danh mục Tính chất (Cấu hình) -> nhóm thống kê.
export async function loadGroupDefs(): Promise<GroupDef[]> {
  const rows = await db("phan_loai_options").orderBy("thu_tu", "asc").orderBy("id", "asc").select("id", "ten_phan_loai");
  return groupDefsFrom(rows as any);
}
