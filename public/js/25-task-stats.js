// ---- Báo cáo - Thống kê > Nhiệm vụ: dashboard tổng hợp theo Tháng / Quý / Năm ----
// Số liệu tính ở server (GET /api/task-stats, xem taskStats.service.ts — quy ước nhóm Kế hoạch/Phát sinh/NVTT/
// BGĐ, khử trùng lặp nhiệm vụ tồn khi gộp Quý/Năm, "Không hoàn thành", đúng hạn/trễ hạn). File này chỉ vẽ.
const TS_STATUS = [
  { key: "ht", label: "Hoàn thành", color: "#7DD3FC" },
  { key: "dang", label: "Đang thực hiện", color: "#F59E0B" },
  { key: "chua", label: "Chưa thực hiện", color: "#CBD5E1" },
  { key: "huy", label: "Hủy", color: "#64748B" },
];
const TS_GROUP_COLOR = { kh: "#7DD3FC", ps: "#EE0033", tt: "#F59E0B", bgd: "#0E7490", khac: "#94A3B8" };
const TS_GROUP_SHORT = { kh: "Kế hoạch", ps: "Phát sinh", tt: "NVTT", bgd: "Giao từ BGĐ", khac: "Khác" };
// Loại Tính chất thêm mới trong danh mục (khoá "c<id>") -> màu lấy lần lượt từ bảng này.
const TS_EXTRA_COLORS = ["#CA8A04", "#2563EB", "#DB2777", "#78350F", "#A16207", "#9F1239", "#0369A1", "#B45309", "#BE185D", "#334155"];
// Danh sách nhóm Tính chất của lần tải hiện tại (server trả theo danh mục), không gồm "Khác".
const tsDefs = () => (ts.data?.group_defs ?? Object.keys(TS_GROUP_SHORT).map((key) => ({ key, short: TS_GROUP_SHORT[key] }))).filter((g) => g.key !== "khac");
function tsGC(k) {
  if (TS_GROUP_COLOR[k]) return TS_GROUP_COLOR[k];
  const extras = tsDefs().filter((g) => !TS_GROUP_COLOR[g.key]);
  const i = Math.max(0, extras.findIndex((g) => g.key === k));
  return TS_EXTRA_COLORS[i % TS_EXTRA_COLORS.length];
}
const tsGS = (k) => ts.data?.group_defs?.find((g) => g.key === k)?.short ?? TS_GROUP_SHORT[k] ?? k;

let tsListPagination = null;
const ts = { data: null, filter: null, ky: "month", year: null, value: null, team: "" };

const tsEsc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const tsPct = (x) => `${Math.round((x || 0) * 100)}%`;
const tsF = (o) => tsEsc(JSON.stringify(o));
const tsDate = (s) => (s ? String(s).slice(0, 10).split("-").reverse().join("/") : "");

function tsInitDefaults() {
  if (ts.year) return;
  const now = new Date();
  ts.year = now.getFullYear();
  ts.value = now.getMonth() + 1;
}

async function loadReportsTask() {
  tsInitDefaults();
  const root = document.getElementById("reports-tab-task");
  if (!root) return;
  if (!root.dataset.ready) {
    root.innerHTML = tsShellHtml();
    root.dataset.ready = "1";
    tsBindShell(root);
    // Phân trang danh sách nhiệm vụ: dùng chung thanh phân trang của hệ thống, mặc định 10 dòng/trang.
    tsListPagination = createPagination("tslist", () => tsRenderList(), "nhiệm vụ");
    tsListPagination.pageSize = 10;
  }
  tsSyncFilterControls();
  const q = new URLSearchParams({ ky: ts.ky, year: ts.year, value: ts.value });
  if (ts.team) q.set("team", ts.team);
  root.querySelector(".ts-body").classList.add("ts-loading");
  try {
    ts.data = await api(`/api/task-stats?${q}${deptParam()}`);
  } finally {
    root.querySelector(".ts-body").classList.remove("ts-loading");
  }
  ts.filter = null;
  tsListPagination?.reset();
  tsPopulateTeams();
  tsRender();
}

function tsShellHtml() {
  return `
  <div class="ts-head">
    <div class="ts-head-title">
      <h2 style="margin:0">Thống kê nhiệm vụ</h2>
      <p class="muted" id="ts-sub"></p>
    </div>
    <button type="button" id="ts-export-btn" class="btn-export"><svg class="icon" aria-hidden="true"><use href="icons.svg#i-download"/></svg>Xuất Excel</button>
  </div>
  <div class="ts-filterbar">
    <div class="ts-seg" role="group" aria-label="Kỳ báo cáo">
      <button type="button" data-ky="month">Tháng</button><button type="button" data-ky="quarter">Quý</button><button type="button" data-ky="year">Năm</button>
    </div>
    <div class="ts-fgroup">
      <select id="ts-value" aria-label="Tháng / Quý"></select>
      <select id="ts-year" aria-label="Năm"></select>
    </div>
    <span class="ts-fsep" aria-hidden="true"></span>
    <label class="ts-fgroup ts-fteam"><span class="muted">Team</span><select id="ts-team"><option value="">Tất cả team</option></select></label>
  </div>
  <div class="ts-body">
    <div class="ts-kpis" id="ts-cards"></div>
    <div class="ts-grid-2">
      <div class="fr-stats-panel">
        <h3 id="ts-matrix-title">Nhiệm vụ theo tính chất qua các tháng</h3>
        <p class="muted rpfr-chart-sub">Bấm vào tên nhóm để bật/tắt đường. 1 nhiệm vụ nhiều nhãn được đếm ở mọi nhóm nó thuộc.</p>
        <div id="ts-matrix"></div>
      </div>
      <div class="fr-stats-panel">
        <h3>Cơ cấu trạng thái</h3>
        <p class="muted rpfr-chart-sub" id="ts-status-sub"></p>
        <div id="ts-status"></div>
        <h3 style="margin-top:18px">Hoàn thành đúng hạn</h3>
        <p class="muted rpfr-chart-sub">So ngày chuyển sang Hoàn thành với Deadline</p>
        <div id="ts-ontime"></div>
      </div>
    </div>
    <div class="fr-stats-panel ts-panel-full">
      <h3 id="ts-trend-title">Xu hướng theo tháng</h3>
      <p class="muted rpfr-chart-sub">Cột: tổng nhiệm vụ (phần đậm = hoàn thành) · Đường: tỷ trọng phát sinh</p>
      <div id="ts-trend"></div>
    </div>
    <div class="fr-stats-panel ts-panel-full">
      <h3>Bản đồ nhiệt theo team</h3>
      <div class="ts-tblwrap" id="ts-team-table"></div>
    </div>
    <div class="ts-grid-2">
      <div class="fr-stats-panel">
        <h3>Quá hạn lâu nhất</h3>
        <div id="ts-overdue"></div>
      </div>
      <div class="fr-stats-panel">
        <h3>Theo lĩnh vực (Tag)</h3>
        <div id="ts-tags"></div>
      </div>
    </div>
    <div class="fr-stats-panel ts-panel-full">
      <div class="ts-list-head"><h3 id="ts-list-title">Danh sách nhiệm vụ</h3><button type="button" class="pptx-link" id="ts-list-clear" hidden>Bỏ lọc</button></div>
      <div class="ts-tblwrap" id="ts-list"></div>
      <div class="pagination-bar" id="tslist-pagination">
        <div class="row"><label for="tslist-page-size" style="margin:0">Số dòng/trang</label>
          <select id="tslist-page-size"><option value="10">10</option><option value="20">20</option><option value="50">50</option><option value="100">100</option></select></div>
        <div class="row">
          <button type="button" id="tslist-page-prev" class="small"><svg class="icon" aria-hidden="true"><use href="icons.svg#i-chevron-left"/></svg>Trước</button>
          <span id="tslist-page-info" class="muted"></span>
          <button type="button" id="tslist-page-next" class="small">Sau<svg class="icon icon-after" aria-hidden="true"><use href="icons.svg#i-chevron-right"/></svg></button>
        </div>
      </div>
    </div>
  </div>`;
}

function tsBindShell(root) {
  const reload = () => loadReportsTask().catch((err) => showToast(err.message));
  root.querySelector(".ts-seg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ky]");
    if (!b || b.dataset.ky === ts.ky) return;
    ts.ky = b.dataset.ky;
    const now = new Date();
    ts.value = ts.ky === "quarter" ? Math.floor(now.getMonth() / 3) + 1 : now.getMonth() + 1;
    reload();
  });
  root.querySelector("#ts-value").addEventListener("change", (e) => ((ts.value = Number(e.target.value)), reload()));
  root.querySelector("#ts-year").addEventListener("change", (e) => ((ts.year = Number(e.target.value)), reload()));
  root.querySelector("#ts-team").addEventListener("change", (e) => ((ts.team = e.target.value), reload()));
  root.querySelector("#ts-export-btn").addEventListener("click", tsExport);
  root.querySelector("#ts-list-clear").addEventListener("click", () => ((ts.filter = null), tsListPagination?.reset(), tsRenderList()));
  root.addEventListener("click", (e) => {
    const cell = e.target.closest("[data-tsf]");
    if (!cell) return;
    ts.filter = JSON.parse(cell.dataset.tsf);
    tsListPagination?.reset();
    tsRenderList();
    document.getElementById("ts-list-title")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

function tsSyncFilterControls() {
  document.querySelectorAll(".ts-seg [data-ky]").forEach((b) => {
    b.classList.toggle("active", b.dataset.ky === ts.ky);
    b.setAttribute("aria-pressed", String(b.dataset.ky === ts.ky));
  });
  document.getElementById("ts-value").hidden = ts.ky === "year";
  const opts = ts.ky === "quarter" ? [1, 2, 3, 4].map((q) => [q, `Quý ${q}`]) : Array.from({ length: 12 }, (_, i) => [i + 1, `Tháng ${i + 1}`]);
  const vs = document.getElementById("ts-value");
  vs.innerHTML = opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
  vs.value = String(ts.value);
  const years = new Set((state.periods ?? []).map((p) => Number(p.year)).filter(Boolean));
  years.add(new Date().getFullYear());
  years.add(ts.year);
  const ys = document.getElementById("ts-year");
  ys.innerHTML = [...years].sort((a, b) => b - a).map((y) => `<option value="${y}">${y}</option>`).join("");
  ys.value = String(ts.year);
}

function tsPopulateTeams() {
  const sel = document.getElementById("ts-team");
  const teams = ts.data?.teams_options ?? [];
  if (ts.team && !teams.includes(ts.team)) teams.push(ts.team);
  sel.innerHTML = `<option value="">Tất cả team</option>` + teams.map((t) => `<option value="${tsEsc(t)}">${tsEsc(t)}</option>`).join("");
  sel.value = ts.team;
}

function tsRender() {
  const d = ts.data;
  if (!d) return;
  document.getElementById("ts-sub").innerHTML = `<b>${tsEsc(d.label)}</b>${ts.team ? ` · Team ${tsEsc(ts.team)}` : ""} <span class="ts-vs">so với ${tsEsc(d.prev_label)}</span>`;
  tsRenderCards(d);
  tsRenderMatrix(d);
  tsRenderStatus(d);
  tsRenderOnTime(d);
  tsRenderTrend(d);
  tsRenderTeamTable(d);
  tsRenderOverdue(d);
  tsRenderTags(d);
  tsRenderList();
}

// Mũi tên so với kỳ trước. goodUp=false: tăng là xấu (VD quá hạn, tỷ trọng phát sinh).
// Kỳ trước dạng ngắn: "Tháng 11/2026" -> "T11/2026", "Quý 3/2026" -> "Q3/2026", "Năm 2025" -> "2025".
const tsShortKy = (l) => String(l ?? "").replace(/^Tháng /, "T").replace(/^Quý /, "Q").replace(/^Năm /, "");

// So với kỳ trước, ghi rõ bằng chữ. short=true (dòng hẹp trong khung): "▲ Tăng 4"; đầy đủ:
// "▲ Tăng 4 so với T11/2026" / "▼ Giảm từ 50% (T11/2026)". Tăng tô xanh, giảm tô đỏ (goodUp không còn dùng).
function tsDelta(cur, prev, { pct = false, goodUp = true, short = false } = {}) {
  if (prev == null) return "";
  const prevFull = ts.data?.prev_label ?? "kỳ trước";
  const prevShort = tsShortKy(prevFull);
  const diff = pct ? Math.round(cur * 100) - Math.round(prev * 100) : cur - prev;
  const tip = `${prevFull}: ${pct ? tsPct(prev) : prev}${diff ? ` → kỳ này ${pct ? tsPct(cur) : cur}` : ""}`;
  if (!diff) return `<span class="ts-delta" title="${tsEsc(tip)}">${short ? "Không đổi" : `Không đổi so với ${prevShort}`}</span>`;
  const up = diff > 0;
  // Quy ước màu theo chiều thay đổi (người dùng chốt): tăng = xanh, giảm = đỏ — với mọi chỉ số.
  const cls = up ? "ts-delta-good" : "ts-delta-bad";
  const verb = up ? "▲ Tăng" : "▼ Giảm";
  const text = pct
    ? short ? `${verb} từ ${tsPct(prev)}` : `${verb} từ ${tsPct(prev)} (${prevShort})`
    : short ? `${verb} ${Math.abs(diff)}` : `${verb} ${Math.abs(diff)} so với ${prevShort}`;
  return `<span class="ts-delta ${cls}" title="${tsEsc(tip)}">${text}</span>`;
}

// Vòng tròn % (SVG) — dùng cho các ô chỉ số.
function tsRing(frac, color, center, sub) {
  const r = 38, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, frac || 0));
  return `<div class="ts-ring"><svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="${r}" fill="none" stroke="#EEF2F6" stroke-width="10"/>
      <circle cx="50" cy="50" r="${r}" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round"
        stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - f)}" transform="rotate(-90 50 50)"/></svg>
    <div class="ts-ring-center"><b>${center}</b>${sub ? `<span>${sub}</span>` : ""}</div></div>`;
}

// Vòng "Cần chú ý": 3 vòng đồng tâm — ngoài: đang quá hạn, giữa: không hoàn thành, trong: hủy; mỗi vòng = tỷ lệ trên
// tổng nhiệm vụ của kỳ (rãnh xám = 100%). Bấm vòng để lọc danh sách.
function tsRiskDonut(d) {
  const s = d.summary;
  const total = Math.max(1, s.total);
  const rings = [
    { label: "Đang quá hạn", n: s.qua_han, color: "#EE0033", f: { qh: 1 }, r: 42 },
    { label: "Không hoàn thành", n: s.khong_hoan_thanh, color: "#F59E0B", f: { kh: 1 }, r: 31 },
    { label: "Hủy", n: s.huy, color: "#64748B", f: { s: "huy" }, r: 20 },
  ];
  const svg = rings
    .map((g) => {
      const C = 2 * Math.PI * g.r;
      const len = (g.n / total) * C;
      return `<g class="ts-radial" data-tsf="${tsF(g.f)}"><title>${tsEsc(g.label)}: ${g.n} / ${s.total} NV (${tsPct(g.n / total)})</title>
        <circle cx="50" cy="50" r="${g.r}" fill="none" stroke="${g.color}" stroke-opacity="0.12" stroke-width="8"/>
        ${g.n ? `<circle class="ts-radial-bar" cx="50" cy="50" r="${g.r}" fill="none" stroke="${g.color}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${Math.max(0.1, len)} ${C}" transform="rotate(-90 50 50)"/>` : ""}</g>`;
    })
    .join("");
  return `<div class="ts-ring ts-risk-rings"><svg viewBox="0 0 100 100" aria-hidden="true">${svg}</svg></div>`;
}

// Khối chỉ số trực quan: Tổng + cơ cấu theo tính chất (thanh ngang) · Tỷ lệ hoàn thành (vòng) ·
// Tỷ trọng phát sinh (vòng) · Rủi ro (quá hạn / không hoàn thành / hủy). Bấm để lọc danh sách bên dưới.
function tsRenderCards(d) {
  const s = d.summary;
  const p = d.prev;
  const groups = tsDefs().map((g) => ({ k: g.key, n: s.groups?.[g.key] ?? 0, prev: p.groups?.[g.key] ?? 0 }));
  const bars = groups
    .map(
      (g) => `<button type="button" class="ts-kbar" data-tsf="${tsF({ g: g.k })}">
        <span class="ts-kbar-label" title="${tsEsc(tsGS(g.k))}"><span class="fr-stat-dot" style="background:${tsGC(g.k)}"></span><span class="ts-kbar-text">${tsEsc(tsGS(g.k))}</span></span>
        <span class="ts-kbar-track"><span style="width:${s.total ? (g.n / s.total) * 100 : 0}%;background:${tsGC(g.k)}"></span></span>
        <span class="ts-kbar-num"><b>${g.n}</b> <span class="muted">${tsPct(s.total ? g.n / s.total : 0)}</span></span>
        ${tsDelta(g.n, g.prev, { short: true })}
      </button>`,
    )
    .join("");
  const open = s.total - s.hoan_thanh - s.huy; // còn đang mở (chưa / đang thực hiện)
  // Mỗi dòng 2 tầng: [ô màu] Tên ........ Số   /   % trên tổng · tăng/giảm so với kỳ trước (chữ nhỏ).
  const risk = (label, n, prevN, f, color, note) => `<button type="button" class="ts-risk2" data-tsf="${tsF(f)}" title="${tsEsc(note)}">
      <span class="ts-risk-sq" style="background:${color}"></span>
      <span class="ts-risk-name">${label}</span>
      <b class="ts-risk-num" style="color:${n ? color : "inherit"}">${n}</b>
      <span class="ts-risk-meta">${tsPct(s.total ? n / s.total : 0)} tổng NV · ${tsDelta(n, prevN, { goodUp: false, short: true })}</span></button>`;
  // Khung Tổng cao cố định (danh sách Tính chất cuộn trong khung) -> 4 khung luôn nằm 1 hàng.
  document.getElementById("ts-cards").classList.remove("ts-kpis-tall");
  document.getElementById("ts-cards").innerHTML = `
    <div class="ts-kpi ts-kpi-total" data-tsf="${tsF({})}" role="button" tabindex="0">
      <div class="ts-kpi-head"><span class="ts-kpi-title">Tổng nhiệm vụ</span>${tsDelta(s.total, p.total)}</div>
      <div class="ts-kpi-big">${s.total}<span class="muted"> nhiệm vụ · ${s.ton} tồn từ kỳ trước</span></div>
      <div class="ts-kbars">${bars}</div>
    </div>
    <div class="ts-kpi" data-tsf="${tsF({ s: "ht" })}" role="button" tabindex="0">
      <div class="ts-kpi-head"><span class="ts-kpi-title">Tỷ lệ hoàn thành</span>${tsDelta(s.ty_le_ht, p.ty_le_ht, { pct: true })}</div>
      ${tsRing(s.ty_le_ht, "#7DD3FC", tsPct(s.ty_le_ht), `${s.hoan_thanh}/${s.total - s.huy} NV`)}
      <div class="ts-kpi-foot muted">Không tính nhiệm vụ Hủy</div>
    </div>
    <div class="ts-kpi" data-tsf="${tsF({ g: "ps" })}" role="button" tabindex="0">
      <div class="ts-kpi-head"><span class="ts-kpi-title">Tỷ trọng phát sinh</span>${tsDelta(s.ty_trong_ps, p.ty_trong_ps, { pct: true, goodUp: false })}</div>
      ${tsRing(s.ty_trong_ps, "#F97316", tsPct(s.ty_trong_ps), `${s.ps}/${s.total} NV`)}
      <div class="ts-kpi-foot muted">Phát sinh / tổng nhiệm vụ</div>
    </div>
    <div class="ts-kpi ts-kpi-risk">
      <div class="ts-kpi-head"><span class="ts-kpi-title">Cần chú ý</span></div>
      ${tsRiskDonut(d)}
      <div class="ts-risks">
        ${risk("Đang quá hạn", s.qua_han, p.qua_han, { qh: 1 }, "#EE0033", "Chưa xong, đã qua Deadline")}
        ${risk("Không hoàn thành", s.khong_hoan_thanh, p.khong_hoan_thanh, { kh: 1 }, "#F59E0B", "Chưa/đang làm khi tháng đã kết thúc")}
        ${risk("Hủy", s.huy, p.huy, { s: "huy" }, "#64748B", "Nhiệm vụ đã hủy")}
      </div>
    </div>`;
}

// Donut chia đoạn theo trạng thái (SVG, mỗi đoạn là 1 vòng tròn dasharray) — đoạn bấm được để lọc.
function tsDonut(parts, total, f, size = 108) {
  const r = 40, c = 2 * Math.PI * r, gap = parts.filter((p) => p.n).length > 1 ? 1.5 : 0;
  let acc = 0;
  const segs = total
    ? parts
        .filter((p) => p.n)
        .map((p) => {
          const len = (p.n / total) * c;
          const seg = `<circle class="ts-donut-seg" cx="50" cy="50" r="${r}" fill="none" stroke="${p.color}" stroke-width="13"
            stroke-dasharray="${Math.max(0.1, len - gap)} ${c}" stroke-dashoffset="${-acc}" transform="rotate(-90 50 50)"
            data-tsf="${tsF({ ...f, s: p.key })}"><title>${tsEsc(p.label)}: ${p.n} (${tsPct(p.n / total)})</title></circle>`;
          acc += len;
          return seg;
        })
        .join("")
    : "";
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" class="ts-donut" aria-hidden="true">
    <circle cx="50" cy="50" r="${r}" fill="none" stroke="#F1F5F9" stroke-width="13"/>${segs}</svg>`;
}

// Tính chất theo thời gian: biểu đồ đường, mỗi nhóm (Kế hoạch / Phát sinh / NVTT / BGĐ / Khác) 1 đường qua các tháng.
// Chỉ số chọn được: Số nhiệm vụ | % hoàn thành | Số quá hạn. Bấm tên nhóm ở chú thích để lọc danh sách bên dưới.
const TS_LINE_METRICS = [
  { key: "total", label: "Số nhiệm vụ" },
  { key: "ty_le_ht", label: "% hoàn thành", pct: true },
  { key: "qua_han", label: "Số quá hạn" },
];
let tsLineMetric = "total";
const tsLineHidden = new Set(); // nhóm đang tắt ở chú thích

// Đường cong mượt không vượt quá dữ liệu (monotone cubic — Fritsch–Carlson): không "võng" xuống dưới 0.
function tsSmoothPath(pts) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : "";
  const n = pts.length, dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i];
  }
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${(pts[i][0] + h).toFixed(1)},${(pts[i][1] + h * t[i]).toFixed(1)} ${(pts[i + 1][0] - h).toFixed(1)},${(pts[i + 1][1] - h * t[i + 1]).toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
  }
  return d;
}

// Đường cong mềm kiểu Chart.js (tension): điểm điều khiển lấy theo hướng 2 điểm lân cận, độ cong vừa phải;
// kẹp trong [yMin, yMax] để không vọt khỏi vùng vẽ (dưới 0% / trên 100%).
function tsSoftPath(pts, tension = 0.32, yMin = -Infinity, yMax = Infinity) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : "";
  const clamp = (y) => Math.max(yMin, Math.min(yMax, y));
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) * tension / 2, c1y = clamp(p1[1] + (p2[1] - p0[1]) * tension / 2);
    const c2x = p2[0] - (p3[0] - p1[0]) * tension / 2, c2y = clamp(p2[1] - (p3[1] - p1[1]) * tension / 2);
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

// Tính chất theo thời gian: đường cong + vùng tô chuyển màu, chú thích bật/tắt từng nhóm, rê chuột hiện thẻ số liệu.
function tsRenderMatrix(d) {
  const box = document.getElementById("ts-matrix");
  const metric = TS_LINE_METRICS.find((m) => m.key === tsLineMetric);
  const firstIdx = d.trend.findIndex((x) => x.total > 0); // bỏ các tháng đầu chưa có nhiệm vụ nào
  const t = firstIdx > 0 ? d.trend.slice(firstIdx) : d.trend;
  const allKeys = [...tsDefs().map((g) => g.key), "khac"].filter((k) => t.some((x) => x.groups?.[k]?.total));
  const keys = allKeys.filter((k) => !tsLineHidden.has(k));
  // Màu riêng của biểu đồ đường (theo bảng màu người dùng chọn — cùng bảng với biểu đồ Theo lĩnh vực): gán lần lượt
  // theo thứ tự nhóm trong danh mục; "Khác" xám nhạt.
  const lineKeys = tsDefs().map((g) => g.key);
  const lc = (k) => (k === "khac" ? "#CBD5E1" : TS_TAG_COLORS[Math.max(0, lineKeys.indexOf(k)) % TS_TAG_COLORS.length]);
  const name = (k) => tsEsc(tsGS(k));
  const val = (x, k) => {
    const g = x.groups?.[k];
    if (!x.total) return null;
    if (!g || !g.total) return metric.pct ? null : 0;
    return metric.pct ? g.ty_le_ht : g[metric.key];
  };
  const fmt = (v) => (v == null ? "—" : metric.pct ? tsPct(v) : String(v));
  const W = 640, H = 270, padL = 36, padR = 18, padT = 18, padB = 32;
  const maxV = metric.pct ? 1 : Math.max(1, ...t.flatMap((x) => keys.map((k) => val(x, k) ?? 0)));
  const niceMax = metric.pct ? 1 : Math.max(4, Math.ceil(maxV / 4) * 4);
  const xOf = (i) => (t.length === 1 ? (padL + W - padR) / 2 : padL + ((W - padL - padR) * i) / (t.length - 1));
  const yOf = (v) => padT + (H - padT - padB) * (1 - v / niceMax);
  const base = yOf(0);
  const hgrid = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => `<line x1="${padL}" x2="${W - padR}" y1="${yOf(niceMax * f)}" y2="${yOf(niceMax * f)}" stroke="#EEF2F6"/><text x="${padL - 8}" y="${yOf(niceMax * f) + 3}" text-anchor="end" class="ts-svg-axis">${metric.pct ? `${Math.round(f * 100)}%` : Math.round(niceMax * f)}</text>`)
    .join("");
  const vgrid = t.map((x, i) => `<line x1="${xOf(i)}" x2="${xOf(i)}" y1="${padT}" y2="${base}" stroke="#EEF2F6" stroke-dasharray="3 4"/><text x="${xOf(i)}" y="${H - 10}" text-anchor="middle" class="ts-svg-axis">${x.label}</text>`).join("");
  // Vẽ nhóm có giá trị lớn ở dưới, nhỏ ở trên -> vùng tô không che mất đường nhỏ.
  const avg = (k) => t.reduce((a, x) => a + (val(x, k) ?? 0), 0);
  const order = [...keys].sort((a, b) => avg(b) - avg(a));
  const defs = order
    .map((k) => `<linearGradient id="ts-grad-${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${lc(k)}" stop-opacity="0.32"/><stop offset="100%" stop-color="${lc(k)}" stop-opacity="0"/></linearGradient>`)
    .join("");
  const series = order
    .map((k) => {
      const color = lc(k);
      const pts = t.map((x, i) => [xOf(i), val(x, k)]).filter((p) => p[1] != null).map((p) => [p[0], yOf(p[1])]);
      if (!pts.length) return "";
      const line = tsSmoothPath(pts);
      const area = `${line} L${pts[pts.length - 1][0].toFixed(1)},${base} L${pts[0][0].toFixed(1)},${base} Z`;
      return `<g class="ts-line" data-k="${k}"><path d="${area}" fill="url(#ts-grad-${k})"/><path d="${line}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round"${k === "khac" ? ' stroke-dasharray="6 5"' : ""}/></g>`;
    })
    .join("");
  // Lớp rê chuột: vạch dọc + chấm tại tháng đang trỏ.
  const hover = `<g class="ts-hover" visibility="hidden"><line class="ts-hover-line" y1="${padT}" y2="${base}" stroke="#94A3B8" stroke-dasharray="4 4"/>${keys
    .map((k) => `<circle class="ts-hover-dot" data-k="${k}" r="6" fill="${lc(k)}" stroke="#fff" stroke-width="3"/>`)
    .join("")}</g><rect class="ts-hover-zone" x="${padL - 10}" y="${padT}" width="${W - padL - padR + 20}" height="${base - padT}" fill="transparent"/>`;
  const legend = allKeys
    .map((k) => {
      const on = !tsLineHidden.has(k);
      return `<button type="button" class="ts-ck${on ? " on" : ""}" data-toggle="${k}" style="--c:${lc(k)}" aria-pressed="${on}">
        <span class="ts-ck-box">${on ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.5l2.6 2.6L12 5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ""}</span>
        <span class="ts-ck-text" title="${name(k)}: ${d.summary.groups?.[k] ?? 0} NV trong ${tsEsc(d.label)}"><b>${name(k)}</b></span><span class="ts-ck-n">${d.summary.groups?.[k] ?? 0}</span></button>`;
    })
    .join("");
  const seg = TS_LINE_METRICS.map((m) => `<button type="button" data-metric="${m.key}" class="${m.key === tsLineMetric ? "active" : ""}">${m.label}</button>`).join("");
  box.innerHTML = `<div class="ts-line-top"><div class="ts-ck-list">${legend}</div><div class="ts-seg ts-seg-sm">${seg}</div></div>
    <div class="ts-line-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="ts-svg" role="img" aria-label="Nhiệm vụ theo tính chất qua các tháng"><defs>${defs}</defs>${hgrid}${vgrid}${series}${hover}</svg>
      <div class="ts-tip" hidden></div>
    </div>`;

  box.querySelector(".ts-seg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-metric]");
    if (b) ((tsLineMetric = b.dataset.metric), tsRenderMatrix(ts.data));
  });
  box.querySelectorAll("[data-toggle]").forEach((b) =>
    b.addEventListener("click", () => {
      const k = b.dataset.toggle;
      if (tsLineHidden.has(k)) tsLineHidden.delete(k);
      else if (allKeys.length - tsLineHidden.size > 1) tsLineHidden.add(k); // luôn giữ ít nhất 1 đường
      tsRenderMatrix(ts.data);
    }),
  );
  const wrap = box.querySelector(".ts-line-wrap");
  const svg = wrap.querySelector("svg"); // KHÔNG lấy box.querySelector("svg") — trúng icon dấu tích ở chú thích
  const tip = box.querySelector(".ts-tip");
  const hov = svg.querySelector(".ts-hover");
  const zone = svg.querySelector(".ts-hover-zone");
  const show = (ev) => {
    const r = svg.getBoundingClientRect();
    const sx = ((ev.clientX - r.left) / r.width) * W;
    let i = 0;
    t.forEach((_, j) => (Math.abs(xOf(j) - sx) < Math.abs(xOf(i) - sx) ? (i = j) : 0));
    const x = t[i];
    hov.setAttribute("visibility", "visible");
    hov.querySelector(".ts-hover-line").setAttribute("x1", xOf(i));
    hov.querySelector(".ts-hover-line").setAttribute("x2", xOf(i));
    hov.querySelectorAll(".ts-hover-dot").forEach((c) => {
      const v = val(x, c.dataset.k);
      c.setAttribute("visibility", v == null ? "hidden" : "visible");
      c.setAttribute("cx", xOf(i));
      c.setAttribute("cy", yOf(v ?? 0));
    });
    const rows = [...keys]
      .sort((a, b) => (val(x, b) ?? -1) - (val(x, a) ?? -1))
      .map((k) => `<div class="ts-tip-row"><span class="ts-tip-dot" style="background:${lc(k)}"></span><span>${name(k)}</span><b>${fmt(val(x, k))}</b></div>`)
      .join("");
    tip.innerHTML = `<div class="ts-tip-head">Tháng ${x.month}/${x.year} · ${tsEsc(metric.label)}</div>${rows}<div class="ts-tip-foot">Tổng tháng: <b>${x.total}</b> NV</div>`;
    tip.hidden = false;
    const px = (xOf(i) / W) * r.width;
    const left = px + 14 + tip.offsetWidth > r.width ? px - 14 - tip.offsetWidth : px + 14;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${Math.max(0, ((padT + 6) / H) * r.height)}px`;
  };
  zone.addEventListener("mousemove", show);
  zone.addEventListener("mouseleave", () => {
    hov.setAttribute("visibility", "hidden");
    tip.hidden = true;
  });
  wrap.addEventListener("mouseleave", () => ((tip.hidden = true), hov.setAttribute("visibility", "hidden")));
}

function tsStackBar(parts, total) {
  if (!total) return `<div class="ts-stack ts-stack-empty"></div>`;
  return `<div class="ts-stack">${parts
    .filter((p) => p.n)
    .map((p) => `<span style="width:${(p.n / total) * 100}%;background:${p.color}" title="${tsEsc(p.label)}: ${p.n}"></span>`)
    .join("")}</div>`;
}

// Cơ cấu trạng thái: donut (giữa = tổng NV) + chú thích kèm thanh tỷ lệ; bấm đoạn màu / dòng để lọc danh sách.
function tsRenderStatus(d) {
  const s = d.summary;
  const parts = TS_STATUS.map((x) => ({ ...x, n: x.key === "ht" ? s.hoan_thanh : s[x.key] }));
  document.getElementById("ts-status-sub").textContent = `Tỷ lệ các trạng thái trong ${d.label}`;
  const rows = parts
    .map(
      (p) => `<button type="button" class="ts-st-row" data-tsf="${tsF({ s: p.key })}">
        <span class="ts-st-name"><span class="fr-stat-dot" style="background:${p.color}"></span>${p.label}</span>
        <span class="ts-st-val"><b>${p.n}</b><span class="muted">${tsPct(s.total ? p.n / s.total : 0)}</span></span>
        <span class="ts-st-track"><span style="width:${s.total ? (p.n / s.total) * 100 : 0}%;background:${p.color}"></span></span>
      </button>`,
    )
    .join("");
  document.getElementById("ts-status").innerHTML = `<div class="ts-st-wrap">
      <div class="ts-st-donut">${tsDonut(parts, s.total, {}, 150)}
        <button type="button" class="ts-mx-center" data-tsf="${tsF({})}"><b>${s.total}</b><span>nhiệm vụ</span></button></div>
      <div class="ts-st-rows">${rows}</div>
    </div>`;
}

// 2 cung nối tiếp (đúng hạn xanh / trễ hạn đỏ) KHÔNG chồng lên nhau — trước đây vẽ cung đỏ cả nửa vòng rồi đè cung
// xanh lên: mép đỏ bên dưới lộ ra quanh viền xanh (răng cưa) + đầu tròn của cung xanh lấn sang đỏ. Giờ mỗi cung chỉ
// vẽ đúng phần của nó, đầu nối phẳng (butt); 2 đầu ngoài cùng bo tròn bằng chấm tròn cùng màu.
function tsGaugeArcs(frac, C) {
  const arc = 'd="M20,94 A70,70 0 0 1 160,94" fill="none" stroke-width="16" stroke-linecap="butt"';
  const okLen = C * frac;
  const parts = [];
  if (okLen > 0) parts.push(`<path ${arc} stroke="#7DD3FC" stroke-dasharray="${okLen} ${C * 2}"/>`);
  if (frac < 1) parts.push(`<path ${arc} stroke="#EE0033" stroke-dasharray="0 ${okLen} ${C - okLen} ${C * 2}"/>`);
  // đầu tròn: trái (điểm bắt đầu) và phải (điểm kết thúc)
  parts.push(`<circle cx="20" cy="94" r="8" fill="${frac > 0 ? "#7DD3FC" : "#EE0033"}"/>`);
  parts.push(`<circle cx="160" cy="94" r="8" fill="${frac < 1 ? "#EE0033" : "#7DD3FC"}"/>`);
  return parts.join("");
}

// Hoàn thành đúng hạn: đồng hồ nửa vòng (tỷ lệ đúng hạn trên số NV đã có ngày hoàn thành) + 3 ô số.
function tsRenderOnTime(d) {
  const s = d.summary;
  const known = s.dung_han + s.tre_han;
  const frac = known ? s.dung_han / known : 0;
  const R = 70, C = Math.PI * R; // nửa chu vi
  const gauge = `<svg viewBox="0 0 180 104" class="ts-gauge" aria-hidden="true">
      <path d="M20,94 A70,70 0 0 1 160,94" fill="none" stroke="#EEF2F6" stroke-width="16" stroke-linecap="round"/>
      ${known ? tsGaugeArcs(frac, C) : ""}
    </svg>`;
  const box = (label, n, color, note) => `<div class="ts-ot-box" title="${tsEsc(note)}"><span class="fr-stat-dot" style="background:${color}"></span><b>${n}</b><span>${label}</span></div>`;
  document.getElementById("ts-ontime").innerHTML = `<div class="ts-ot">
      <div class="ts-ot-gauge">${gauge}<div class="ts-ot-center"><b>${known ? tsPct(frac) : "—"}</b><span>${known ? "đúng hạn" : "chưa có dữ liệu"}</span></div></div>
      <div class="ts-ot-boxes">
        ${box("Đúng hạn", s.dung_han, "#7DD3FC", "Hoàn thành trước hoặc đúng Deadline")}
        ${box("Trễ hạn", s.tre_han, "#EE0033", "Hoàn thành sau Deadline")}
        ${box("Chưa có ngày", s.chua_co_ngay, "#CBD5E1", "Hoàn thành trước khi hệ thống ghi nhận ngày hoàn thành, hoặc không có Deadline")}
      </div>
    </div>
    ${known ? "" : `<p class="muted ts-line-note">Số liệu có dần khi nhiệm vụ được chuyển sang Hoàn thành (hệ thống ghi nhận ngày hoàn thành từ 12/2026).</p>`}`;
}

function tsRenderTrend(d) {
  document.getElementById("ts-trend-title").textContent = ts.ky === "month" ? "Xu hướng 12 tháng gần nhất" : "Xu hướng theo tháng trong kỳ";
  const t = d.trend;
  const box = document.getElementById("ts-trend");
  const H = 260;
  const W = Math.max(320, Math.round(box.clientWidth || 560)), padL = 30, padR = 40, padT = 18, padB = 28;
  const max = Math.max(1, ...t.map((x) => x.total));
  const bw = (W - padL - padR) / t.length;
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const yp = (v) => padT + (H - padT - padB) * (1 - v);
  let bars = "";
  let pts = [];
  t.forEach((x, i) => {
    const cx = padL + bw * i + bw / 2;
    const w = Math.min(28, bw * 0.6);
    bars += `<rect x="${cx - w / 2}" y="${y(x.total)}" width="${w}" height="${H - padB - y(x.total)}" fill="#E0F2FE" rx="3"><title>${x.label}: ${x.total} NV</title></rect>`;
    bars += `<rect x="${cx - w / 2}" y="${y(x.hoan_thanh)}" width="${w}" height="${H - padB - y(x.hoan_thanh)}" fill="#7DD3FC" rx="3"><title>${x.label}: ${x.hoan_thanh} hoàn thành</title></rect>`;
    if (x.total) bars += `<text x="${cx}" y="${y(x.total) - 4}" text-anchor="middle" class="ts-svg-num">${x.total}</text>`;
    bars += `<text x="${cx}" y="${H - 8}" text-anchor="middle" class="ts-svg-axis">${x.label}</text>`;
    if (x.total) pts.push([cx, yp(x.ty_trong_ps), x]);
  });
  const line = pts.length > 1 ? `<polyline fill="none" stroke="#F97316" stroke-width="2" points="${pts.map((p) => p.slice(0, 2).join(",")).join(" ")}"/>` : "";
  const dots = pts.map(([cx, cy, x]) => `<circle cx="${cx}" cy="${cy}" r="3.5" fill="#F97316"><title>${x.label}: phát sinh ${tsPct(x.ty_trong_ps)}</title></circle>`).join("");
  const axisR = [0, 0.5, 1].map((v) => `<text x="${W - padR + 6}" y="${yp(v) + 4}" class="ts-svg-axis">${v * 100}%</text>`).join("");
  document.getElementById("ts-trend").innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="ts-svg" role="img" aria-label="Xu hướng nhiệm vụ theo tháng">
    <line x1="${padL}" x2="${W - padR}" y1="${H - padB}" y2="${H - padB}" stroke="#E2E8F0"/>${bars}${line}${dots}${axisR}</svg>
    <div class="rpfr-legend"><span class="rpfr-legend-item"><span class="fr-stat-dot" style="background:#E0F2FE"></span>Tổng NV</span><span class="rpfr-legend-item"><span class="fr-stat-dot" style="background:#7DD3FC"></span>Hoàn thành</span><span class="rpfr-legend-item"><span class="fr-stat-dot" style="background:#F97316"></span>Tỷ trọng phát sinh</span></div>`;
}

// Bảng tổng hợp theo team -> bản đồ nhiệt: mỗi ô là 1 ô màu, độ đậm theo giá trị so với lớn nhất của cột (mỗi cột 1 tông
// màu riêng); cột Tổng là thanh ngang. Bấm ô để lọc danh sách. Cột tỷ lệ (%) so theo 0–100%.
function tsRenderTeamTable(d) {
  const el = document.getElementById("ts-team-table");
  const teams = d.teams;
  if (!teams.length) return (el.innerHTML = `<p class="muted">Chưa có dữ liệu.</p>`);
  const cols = [
    // Cột tính chất theo danh mục (kể cả loại thêm mới); "Tỷ trọng PS" ngay sau Phát sinh.
    ...tsDefs().flatMap((g) => {
      const col = { k: `g_${g.key}`, gk: g.key, grp: "tc", label: g.key === "bgd" ? "BGĐ" : g.short, color: tsGC(g.key), f: { g: g.key } };
      return g.key === "ps" ? [col, { k: "ty_trong_ps", grp: "tc", label: "Tỷ trọng PS", color: "#F97316", pct: true }] : [col];
    }),
    { k: "hoan_thanh", grp: "kq", label: "Hoàn thành", color: "#0284C7", f: { s: "ht" } },
    { k: "ty_le_ht", grp: "kq", label: "% HT", color: "#0284C7", pct: true },
    { k: "qua_han", grp: "kq", label: "Quá hạn", color: "#EE0033", f: { qh: 1 } },
    { k: "huy", grp: "kq", label: "Hủy", color: "#64748B", f: { s: "huy" } },
  ];
  const valOf = (t, c) => (c.gk ? t.groups?.[c.gk] ?? 0 : t[c.k]);
  const maxOf = (c) => (c.pct ? 1 : c.score ? 100 : Math.max(1, ...teams.map((t) => valOf(t, c) ?? 0)));
  const maxes = Object.fromEntries(cols.map((c) => [c.k, maxOf(c)]));
  const maxTotal = Math.max(1, ...teams.map((t) => t.total));
  const hex = (c, a) => {
    const n = parseInt(c.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  };
  const cell = (t, c) => {
    const v = valOf(t, c);
    if (v == null) return `<td><span class="ts-hm ts-hm-empty">–</span></td>`;
    const a = v ? 0.12 + 0.78 * Math.min(1, v / maxes[c.k]) : 0;
    const text = c.pct ? tsPct(v) : c.score ? Math.round(v * 10) / 10 : v;
    const dark = a > 0.55; // nền đậm -> chữ trắng
    const attrs = c.f && v ? ` data-tsf="${tsF({ team: t.team, ...c.f })}" role="button"` : "";
    return `<td><span class="ts-hm${c.f && v ? " ts-hm-click" : ""}${v ? "" : " ts-hm-zero"}"${attrs} style="background:${v ? hex(c.color, a) : "transparent"};${dark ? "color:#fff" : ""}" title="${tsEsc(`${t.team} · ${c.label}: ${text}`)}">${text}</span></td>`;
  };
  el.innerHTML = `<table class="ts-hm-table" style="--ts-hm-cols:${cols.length}">
    <colgroup><col class="ts-hm-c-team"/><col class="ts-hm-c-total"/>${cols.map(() => "<col/>").join("")}</colgroup>
    <thead>
      <tr class="ts-hm-grp"><th rowspan="2" class="ts-hm-team">Team</th><th rowspan="2" class="ts-hm-total-h">Tổng NV</th>
        <th colspan="${cols.filter((c) => c.grp === "tc").length}"><span>Cơ cấu theo tính chất</span></th>
        <th colspan="${cols.filter((c) => c.grp === "kq").length}" class="ts-hm-sep"><span>Kết quả thực hiện</span></th></tr>
      <tr>${cols.map((c, i) => `<th${i && c.grp !== cols[i - 1].grp ? ' class="ts-hm-sep"' : ""}><span class="ts-hm-h"><span class="fr-stat-dot" style="background:${c.color}"></span>${c.label}</span></th>`).join("")}</tr>
    </thead>
    <tbody>${teams
      .map(
        (t) => `<tr><td class="ts-hm-team">${tsEsc(t.team)}</td>
        <td class="ts-hm-total"><button type="button" class="ts-hm-bar" data-tsf="${tsF({ team: t.team })}"><span style="width:${(t.total / maxTotal) * 100}%"></span><b>${t.total}</b></button></td>
        ${cols.map((c, i) => (i && c.grp !== cols[i - 1].grp ? cell(t, c).replace("<td>", '<td class="ts-hm-sep">') : cell(t, c))).join("")}</tr>`,
      )
      .join("")}</tbody></table>
    <p class="muted ts-line-note">Màu càng đậm = giá trị càng cao so với các team khác (cột % so theo 0–100%). Bấm ô để xem danh sách.</p>`;
}
// Quá hạn lâu nhất: biểu đồ lollipop ngang — mỗi nhiệm vụ 1 thanh dài theo số ngày quá hạn, đầu tròn ghi số ngày;
// màu theo mức độ (≥30 ngày đỏ, 14–29 cam, <14 vàng cam). Rê chuột xem tên đầy đủ; bấm -> lọc quá hạn của team đó.
function tsRenderOverdue(d) {
  const el = document.getElementById("ts-overdue");
  // Tất cả nhiệm vụ quá hạn (lâu nhất trước); khung cao cố định, nhiều thì cuộn trong khung.
  const top = d.rows.filter((r) => r.qua_han).sort((a, b) => b.qua_han_ngay - a.qua_han_ngay);
  if (!top.length) return (el.innerHTML = `<p class="muted">Không có nhiệm vụ quá hạn.</p>`);
  const max = Math.max(...top.map((r) => r.qua_han_ngay), 1);
  const sev = (n) => (n >= 30 ? "#EE0033" : n >= 14 ? "#F97316" : "#F59E0B");
  el.innerHTML = `<div class="ts-lolli">${top
    .map((r) => {
      const c = sev(r.qua_han_ngay);
      return `<button type="button" class="ts-lolli-row" data-tsf="${tsF({ team: r.team || "(Không có team)", qh: 1 })}" title="${tsEsc(`${r.nhiem_vu} · ${r.team ?? ""} · Deadline ${tsDate(r.deadline)} · quá hạn ${r.qua_han_ngay} ngày`)}">
        <span class="ts-lolli-name"><span>${tsEsc(r.nhiem_vu)}</span><small>${tsEsc(r.team ?? "")} · Deadline ${tsDate(r.deadline)}</small></span>
        <span class="ts-lolli-track"><span class="ts-lolli-stem" style="width:calc(${(r.qua_han_ngay / max) * 100}% - 14px);background:${c}"></span><span class="ts-lolli-dot" style="left:calc(${(r.qua_han_ngay / max) * 100}% - 14px);background:${c}">${r.qua_han_ngay}</span></span>
      </button>`;
    })
    .join("")}</div>
    <div class="rpfr-legend ts-lolli-legend"><span class="rpfr-legend-item"><span class="fr-stat-dot" style="background:#EE0033"></span>≥ 30 ngày</span><span class="rpfr-legend-item"><span class="fr-stat-dot" style="background:#F97316"></span>14–29 ngày</span><span class="rpfr-legend-item"><span class="fr-stat-dot" style="background:#F59E0B"></span>&lt; 14 ngày</span><span class="muted" style="margin-left:auto">${top.length} nhiệm vụ quá hạn · số trong chấm = số ngày</span></div>`;
}

// Theo lĩnh vực (Tag): biểu đồ vòng đồng tâm (radial bar) — mỗi Tag 1 vòng, bắt đầu ở đỉnh chạy theo chiều kim đồng
// hồ, dài tối đa 3/4 vòng (Tag nhiều nhất); nhãn "Tên · số · %" đặt ở góc trên-trái (phần vòng để trống). Bấm để lọc.
const TS_TAG_COLORS = ["#7DD3FC", "#0E7490", "#F59E0B", "#F97316", "#E8618C", "#0284C7", "#EE0033", "#94A3B8", "#FCD34D", "#64748B"];
function tsRenderTags(d) {
  const el = document.getElementById("ts-tags");
  if (!d.tags.length) return (el.innerHTML = `<p class="muted">Chưa có nhiệm vụ gắn Tag.</p>`);
  const tags = d.tags.slice(0, 10);
  const total = d.tags.reduce((a, t) => a + t.count, 0);
  const tagged = d.rows.filter((r) => String(r.tag ?? "").trim()).length;
  const max = Math.max(...tags.map((t) => t.count), 1);
  const n = tags.length;
  const S = 380, cx = S / 2 + 20, cy = S / 2;
  const thick = n > 7 ? 10 : 13, step = thick + (n > 7 ? 5 : 7);
  const R0 = S / 2 - 12; // bán kính vòng ngoài cùng
  const pt = (r, deg) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };
  const arc = (r, deg) => {
    const [x0, y0] = pt(r, 0);
    const [x1, y1] = pt(r, Math.max(0.5, deg));
    return `M${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 ${deg > 180 ? 1 : 0} 1 ${x1.toFixed(1)},${y1.toFixed(1)}`;
  };
  const rings = tags
    .map((t, i) => {
      const r = R0 - i * step;
      const color = TS_TAG_COLORS[i % TS_TAG_COLORS.length];
      const deg = (t.count / max) * 270;
      return `<g class="ts-radial" data-tsf="${tsF({ tag: t.tag })}">
        <path d="${arc(r, 270)}" fill="none" stroke="#F1F5F9" stroke-width="${thick}" stroke-linecap="round"/>
        <path class="ts-radial-bar" d="${arc(r, deg)}" fill="none" stroke="${color}" stroke-width="${thick}" stroke-linecap="round"><title>${tsEsc(t.tag)}: ${t.count} NV (${tsPct(t.count / total)})</title></path>
        <text x="${cx - 10}" y="${cy - r + 4}" text-anchor="end" class="ts-radial-lbl">${tsEsc(t.tag.length > 24 ? `${t.tag.slice(0, 23)}…` : t.tag)} <tspan class="ts-radial-val" fill="${color === "#7DD3FC" || color === "#FCD34D" ? "#0284C7" : color}">${t.count} · ${tsPct(t.count / total)}</tspan></text>
      </g>`;
    })
    .join("");
  const rest = d.tags.length - tags.length;
  el.innerHTML = `<svg viewBox="0 0 ${S + 40} ${S}" class="ts-radial-svg" role="img" aria-label="Nhiệm vụ theo lĩnh vực">${rings}
      <text x="${cx}" y="${cy + 4}" text-anchor="middle" class="ts-radial-center">${tagged}</text>
      <text x="${cx}" y="${cy + 20}" text-anchor="middle" class="ts-svg-axis">NV có Tag</text></svg>
    <p class="muted ts-line-note">Độ dài vòng so với Tag nhiều nhất · % = trên tổng lượt gắn Tag (${total})${rest ? ` · còn ${rest} Tag khác` : ""}. Bấm vòng để xem danh sách.</p>`;
}

function tsFilteredRows() {
  const f = ts.filter;
  const rows = ts.data?.rows ?? [];
  if (!f) return rows;
  return rows.filter(
    (r) =>
      (!f.g || r.groups.includes(f.g)) &&
      (!f.s || r.status === f.s) &&
      (!f.qh || r.qua_han) &&
      (!f.kh || ((r.status === "chua" || r.status === "dang") && tsMonthEnded(r.ky))) &&
      (!f.team || (r.team || "(Không có team)") === f.team) &&
      (!f.tag || tsHasTag(r, f.tag)),
  );
}
function tsMonthEnded(ky) {
  const [m, y] = ky.slice(1).split("/").map(Number);
  const now = new Date();
  return y * 12 + m < now.getFullYear() * 12 + now.getMonth() + 1;
}
function tsHasTag(r, tag) {
  return (r.tag ?? "").split(",").map((x) => x.trim()).includes(tag);
}

function tsFilterLabel(f) {
  if (!f) return "";
  const st = TS_STATUS.find((x) => x.key === f.s)?.label;
  return [f.team && `Team ${f.team}`, f.g && tsGS(f.g), st, f.qh && "Quá hạn", f.kh && "Không hoàn thành", f.tag && `Tag ${f.tag}`].filter(Boolean).join(" · ") || "Tất cả";
}

function tsRenderList() {
  const rows = tsFilteredRows();
  document.getElementById("ts-list-title").textContent = `Danh sách nhiệm vụ${ts.filter ? ` — ${tsFilterLabel(ts.filter)}` : ""} (${rows.length})`;
  document.getElementById("ts-list-clear").hidden = !ts.filter;
  const st = (r) => {
    const m = TS_STATUS.find((x) => x.key === r.status);
    return `<span class="ts-st" style="--c:${m.color}">${tsEsc(r.trang_thai)}</span>`;
  };
  const pageRows = tsListPagination ? tsListPagination.slice(rows) : rows.slice(0, 10);
  document.getElementById("ts-list").innerHTML = rows.length
    ? `<table class="ts-table"><thead><tr><th>Kỳ</th><th>Team</th><th>Nhiệm vụ</th><th>Tính chất</th><th>Trạng thái</th><th>Deadline</th><th>Ngày hoàn thành</th></tr></thead><tbody>${pageRows
        .map(
          (r) => `<tr><td>${r.ky}</td><td>${tsEsc(r.team ?? "")}</td><td>${tsEsc(r.nhiem_vu)}</td><td>${r.groups.map((g) => `<span class="ts-chip" style="--c:${tsGC(g)}">${tsGS(g)}</span>`).join("")}</td><td>${st(r)}${r.qua_han ? `<span class="ts-ov-chip" title="Đã qua Deadline ${r.qua_han_ngay} ngày mà chưa hoàn thành">Quá hạn ${r.qua_han_ngay} ngày</span>` : ""}</td><td>${tsDate(r.deadline)}</td><td>${tsDate(r.hoan_thanh_at)}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : `<p class="muted">Không có nhiệm vụ.</p>`;
}

// Xuất CSV (mở bằng Excel): phần tổng hợp + bảng theo team + danh sách nhiệm vụ đang lọc.
function tsExport() {
  const d = ts.data;
  if (!d) return;
  const s = d.summary;
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [];
  const row = (...xs) => lines.push(xs.map(q).join(","));
  row(`Thống kê nhiệm vụ — ${d.label}${ts.team ? ` — Team ${ts.team}` : ""}`);
  row();
  row("Chỉ số", d.label, d.prev_label);
  [
    ["Tổng nhiệm vụ", "total"],
    ["Hoàn thành", "hoan_thanh"], ["Đang thực hiện", "dang"], ["Chưa thực hiện", "chua"], ["Hủy", "huy"],
    ["Không hoàn thành", "khong_hoan_thanh"], ["Đang quá hạn", "qua_han"], ["Đúng hạn", "dung_han"], ["Trễ hạn", "tre_han"],
  ].forEach(([l, k]) => row(l, s[k], d.prev[k]));
  tsDefs().forEach((g) => row(g.short, s.groups?.[g.key] ?? 0, d.prev.groups?.[g.key] ?? 0));
  row("Tỷ trọng phát sinh", tsPct(s.ty_trong_ps), tsPct(d.prev.ty_trong_ps));
  row("Tỷ lệ hoàn thành", tsPct(s.ty_le_ht), tsPct(d.prev.ty_le_ht));
  row();
  row("Tính chất", "Tổng", "Hoàn thành", "Đang TH", "Chưa TH", "Hủy", "Quá hạn", "% HT");
  d.matrix.forEach((m) => row(m.label, m.total, m.hoan_thanh, m.dang, m.chua, m.huy, m.qua_han, tsPct(m.ty_le_ht)));
  row();
  row("Team", "Tổng", ...tsDefs().map((g) => g.short), "Tỷ trọng PS", "Hoàn thành", "Hủy", "Quá hạn", "% HT");
  d.teams.forEach((t) => row(t.team, t.total, ...tsDefs().map((g) => t.groups?.[g.key] ?? 0), tsPct(t.ty_trong_ps), t.hoan_thanh, t.huy, t.qua_han, tsPct(t.ty_le_ht)));
  row();
  row("Kỳ", "Team", "Nhiệm vụ", "Tính chất", "Trạng thái", "Deadline", "Ngày hoàn thành", "Quá hạn (ngày)");
  tsFilteredRows().forEach((r) => row(r.ky, r.team, r.nhiem_vu, r.tinh_chat, r.trang_thai, tsDate(r.deadline), tsDate(r.hoan_thanh_at), r.qua_han_ngay || ""));
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Thong-ke-nhiem-vu-${d.label.replace(/[^\p{L}\p{N}]+/gu, "-")}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Đổi kích thước cửa sổ -> vẽ lại 2 biểu đồ vẽ theo bề rộng thật của khung.
let tsResizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(tsResizeTimer);
  tsResizeTimer = setTimeout(() => {
    const root = document.getElementById("reports-tab-task");
    if (!ts.data || !root || root.hidden || !root.offsetParent) return;
    tsRenderTrend(ts.data);
  }, 200);
});

// Tooltip dạng thẻ nổi cho toàn dashboard (thay tooltip mặc định của trình duyệt): áp cho mọi phần có title / <title>
// (đoạn donut, vòng, ô bản đồ nhiệt, cột…). Lần đầu rê chuột vào thì chuyển title -> data-tip để không hiện 2 tooltip.
(function tsFloatingTip() {
  const root = document.getElementById("reports-tab-task");
  if (!root) return;
  const tip = document.createElement("div");
  tip.className = "ts-ftip";
  tip.hidden = true;
  document.body.appendChild(tip);
  const colorOf = (el) => {
    const c = el.getAttribute?.("stroke") || el.getAttribute?.("fill") || el.style?.background || "";
    return /^(#|rgb)/.test(c) && c !== "#fff" && c !== "transparent" ? c : "";
  };
  const resolve = (target) => {
    for (let el = target; el && el !== root; el = el.parentNode) {
      if (el.dataset?.tip) return el;
      const t = el.querySelector?.(":scope > title");
      if (t) {
        el.dataset.tip = t.textContent;
        t.remove();
        return el;
      }
      if (el.getAttribute?.("title")) {
        el.dataset.tip = el.getAttribute("title");
        el.removeAttribute("title");
        return el;
      }
    }
    return null;
  };
  const place = (e) => {
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = e.clientX + 14, y = e.clientY + 14;
    if (x + w > window.innerWidth - 8) x = e.clientX - w - 14;
    if (y + h > window.innerHeight - 8) y = e.clientY - h - 14;
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(8, y)}px`;
  };
  root.addEventListener("mouseover", (e) => {
    const el = resolve(e.target);
    if (!el) return (tip.hidden = true);
    const text = el.dataset.tip;
    const i = text.indexOf(": ");
    const color = colorOf(el.matches?.("circle,path,rect,span") ? el : el.querySelector?.(".ts-radial-bar,.ts-donut-seg") || el);
    const dot = color ? `<span class="ts-tip-dot" style="background:${color}"></span>` : "";
    // Dạng ngắn "Nhãn: giá trị" (đoạn biểu đồ) -> nhãn trái, giá trị đậm phải. Dạng dài (tên nhiệm vụ có thể chứa
    // dấu ":") -> tách theo " · " thành nhiều dòng, dòng đầu đậm, chữ tự xuống dòng — không tách theo ":" nữa.
    const short = i > 0 && i <= 40 && text.length - i <= 30 && !text.includes(" · ");
    if (short) {
      tip.innerHTML = `<div class="ts-ftip-row">${dot}<span>${tsEsc(text.slice(0, i))}</span><b>${tsEsc(text.slice(i + 2))}</b></div>`;
    } else {
      const [head, ...rest] = text.split(" · ");
      tip.innerHTML = `<div class="ts-ftip-row ts-ftip-long">${dot}<b>${tsEsc(head)}</b></div>${rest.length ? `<div class="ts-ftip-sub">${rest.map(tsEsc).join("<br>")}</div>` : ""}`;
    }
    tip.hidden = false;
    place(e);
  });
  root.addEventListener("mousemove", (e) => !tip.hidden && place(e));
  root.addEventListener("mouseout", (e) => {
    if (!e.relatedTarget || !root.contains(e.relatedTarget) || !resolve(e.relatedTarget)) tip.hidden = true;
  });
  window.addEventListener("scroll", () => (tip.hidden = true), true);
})();
