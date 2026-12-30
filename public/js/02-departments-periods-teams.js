// ---- Phòng ban (department scoping) ----
const DEPT_LS_KEY = "backlog.currentDepartmentId";

// Trả về "&department_id=X" (hoặc "?..." tuỳ prefix) để nối vào URL API. Rỗng
// khi chưa chọn phòng.
function deptParam(prefix = "&") {
  return state.currentDepartmentId != null
    ? `${prefix}department_id=${state.currentDepartmentId}`
    : "";
}

// Bảng màu monogram cho phòng — dẫn xuất từ bảng màu team (cùng 18 hue, thứ
// tự khớp TEAM_BAR_HEX ở 08-home.js) nhưng NHẬT HƠN 1 BẬC (hsl(H, 42%, 56%)
// thay vì 45%/48%) theo yêu cầu user ("cho màu nhạt hơn xíu"), và hue xanh
// lá 140° của slot 2 đổi thành NGỌC 170° (xanh lá trông "lệch tông" với bộ
// chủ đạo san hô/kem — user phản hồi riêng). Chữ trắng vẫn đọc được trên cả
// 18 màu. Gán màu theo vị trí phòng trong danh sách, vượt 18 phòng quay vòng.
const DEPT_COLORS = [
  "#be6060", "#60beae", "#9f60be", "#bebe60", "#609fbe", "#be607f",
  "#60be60", "#7f60be", "#be9f60", "#60bebe", "#be609f", "#7fbe60",
  "#6060be", "#be7f60", "#60be9f", "#be60be", "#9fbe60", "#607fbe",
];
function deptColor(dept) {
  const i = Math.max(0, state.departments.findIndex((d) => d.id === dept.id));
  return DEPT_COLORS[i % DEPT_COLORS.length];
}

function deptMonogram(dept) {
  if (dept.code) return dept.code.trim().slice(0, 3).toUpperCase();
  const words = dept.name.replace(/^Phòng\s+/i, "").trim().split(/\s+/);
  const letters = words.length >= 2 ? words[0][0] + words[1][0] : dept.name.slice(0, 2);
  return letters.toUpperCase();
}

async function loadDepartments() {
  state.departments = await api("/api/departments");

  // Tài khoản bị giới hạn theo phòng ban (Quy tắc 9.2, state.userScope từ
  // checkAuth()) -> LUÔN ép về đúng phòng được gán, bỏ qua lựa chọn đã lưu
  // ở localStorage — khoá switcher ở renderDeptSwitcher() bên dưới. Server
  // vẫn tự chặn nếu FE bị bypass, đây chỉ là khớp hiển thị với thực tế.
  if (!state.userScope.all) {
    state.currentDepartmentId = state.userScope.departmentId ?? null;
    renderDeptSwitcher();
    return;
  }

  let saved = null;
  try {
    saved = Number(localStorage.getItem(DEPT_LS_KEY));
  } catch {}
  const exists = state.departments.some((d) => d.id === saved);
  state.currentDepartmentId = exists ? saved : state.departments[0]?.id ?? null;
  renderDeptSwitcher();
}

// Tên phòng (kèm mã) — hiện đầy đủ ở tooltip khi tên trong panel bị cắt "…".
function deptFullLabel(d) {
  return d.code ? `${d.name} (${d.code})` : d.name;
}

// Tooltip đọc đủ tên: hiện ngay khi rê chuột vào 1 dòng có tên bị cắt.
function showDeptTip(optionEl, text) {
  const nameEl = optionEl.querySelector(".dept-option-name");
  if (nameEl && nameEl.scrollWidth <= nameEl.clientWidth) return; // không bị cắt -> khỏi cần
  const s = el.deptSwitcher.getBoundingClientRect();
  const o = optionEl.getBoundingClientRect();
  el.deptTip.textContent = text;
  el.deptTip.style.top = `${o.top - s.top}px`;
  el.deptTip.hidden = false;
  requestAnimationFrame(() => el.deptTip.classList.add("show"));
}
function hideDeptTip() {
  el.deptTip.classList.remove("show");
  el.deptTip.hidden = true;
}

function renderDeptSwitcher() {
  const current = state.departments.find((d) => d.id === state.currentDepartmentId);

  // Tài khoản bị giới hạn theo phòng ban -> khoá hẳn switcher (không cho mở
  // panel chọn phòng khác — server cũng sẽ từ chối nếu cố tình gọi API với
  // department_id khác). Chưa được Admin gán phòng ban nào -> departmentId
  // null, hiển thị rõ để người dùng biết cần liên hệ Admin thay vì tưởng lỗi.
  if (!state.userScope.all) {
    el.deptTrigger.classList.add("dept-trigger-locked");
    el.deptTrigger.setAttribute("aria-disabled", "true");
    if (current) {
      el.deptTriggerMono.textContent = deptMonogram(current);
      el.deptTriggerMono.style.background = deptColor(current);
      el.deptTriggerName.textContent = current.name;
      el.deptTrigger.title = `${deptFullLabel(current)} — Tài khoản chỉ xem được phòng ban này.`;
    } else {
      el.deptTriggerMono.textContent = "--";
      el.deptTriggerName.textContent = "Chưa gán phòng ban";
      el.deptTrigger.title = "Tài khoản chưa được gán Phòng ban. Liên hệ Admin để được cấp quyền xem dữ liệu.";
    }
    el.deptPanel.innerHTML = "";
    closeDeptPanel();
    return;
  }
  el.deptTrigger.classList.remove("dept-trigger-locked");
  el.deptTrigger.removeAttribute("aria-disabled");

  if (current) {
    el.deptTriggerMono.textContent = deptMonogram(current);
    el.deptTriggerMono.style.background = deptColor(current);
    el.deptTriggerName.textContent = current.name;
    el.deptTrigger.title = deptFullLabel(current);
  } else {
    el.deptTriggerMono.textContent = "--";
    el.deptTriggerName.textContent = "—";
    el.deptTrigger.title = "";
  }

  // "Quản lý phòng ban…" chỉ mở được Cấu hình (role !== admin không được
  // vào, xem checkAuth() ở 09-main.js) — nút này gọi thẳng
  // document.querySelector('.nav-item[data-page="config"]').click(), BỎ
  // QUA thuộc tính hidden của nút nav (click() vẫn chạy handler dù nút
  // đang ẩn) nên phải tự chặn ở đây, không chỉ dựa vào nav bị ẩn. Cùng điều
  // kiện với configNav: SSO tắt (dev/test) hiện sẵn cho tiện; SSO bật thì
  // chỉ admin thấy.
  const canOpenConfig = !document.body.dataset.role || document.body.dataset.role === "admin";
  el.deptPanel.innerHTML =
    `<div class="dept-panel-title">Chuyển phòng ban</div>` +
    state.departments
      .map(
        (d) => `
      <button type="button" class="dept-option${d.id === state.currentDepartmentId ? " active" : ""}" role="menuitem" data-dept-id="${d.id}">
        <span class="dept-mono" style="background:${deptColor(d)}">${deptMonogram(d)}</span>
        <span class="dept-option-name">${d.name}</span>
        <span class="dept-option-check">${svgIcon("i-check")}</span>
      </button>`,
      )
      .join("") +
    (canOpenConfig
      ? `<div class="dept-panel-sep"></div>` +
        `<button type="button" class="dept-option dept-option-manage" role="menuitem" data-dept-manage="1" title="Quản lý phòng ban">
      <span class="dept-mono" style="background:var(--amber-100);color:var(--amber-800)"><svg class="icon" aria-hidden="true"><use href="icons.svg#i-sliders"/></svg></span>
      <span class="dept-option-name">Quản lý phòng ban…</span>
    </button>`
      : "");

  el.deptPanel.querySelectorAll("[data-dept-id]").forEach((btn) => {
    const dept = state.departments.find((d) => d.id === Number(btn.dataset.deptId));
    btn.addEventListener("click", () => selectDepartment(Number(btn.dataset.deptId)));
    btn.addEventListener("mouseenter", () => showDeptTip(btn, deptFullLabel(dept)));
    btn.addEventListener("mouseleave", hideDeptTip);
  });
  const manageBtn = el.deptPanel.querySelector("[data-dept-manage]");
  if (manageBtn) {
    manageBtn.addEventListener("mouseenter", () => showDeptTip(manageBtn, "Quản lý phòng ban"));
    manageBtn.addEventListener("mouseleave", hideDeptTip);
    manageBtn.addEventListener("click", () => {
      closeDeptPanel();
      document.querySelector('.nav-item[data-page="config"]')?.click();
      document.querySelector('#config-subnav .pill[data-tab="phongban"]')?.click();
    });
  }

  applyDeptModeSidebarNav();
}

// 3 tab CSKH (Sự cố/Hỗ trợ ticket/Tỉ lệ khởi tạo — dữ liệu tính theo team,
// xem 05-cskh.js) đã nhập vào Team & Nhân sự sau tab Chấm công. Phòng ban
// tính KPI theo Task (không chia team) thì ẩn 3 tab này; đang đứng ở 1
// trong 3 tab thì tự chuyển về tab Nhân sự.
function applyDeptModeSidebarNav() {
  const theoTask = homeCachTinhKpiTheoTask();
  const cskhTabs = ["incidents", "tickets", "creation-rates"];
  cskhTabs.forEach((tab) => {
    const pill = document.querySelector(`#team-subnav .pill[data-tab="${tab}"]`);
    if (pill) pill.hidden = theoTask;
  });
  if (theoTask) {
    const activeCskh = document.querySelector(
      cskhTabs.map((tab) => `#team-subnav .pill.active[data-tab="${tab}"]`).join(", "),
    );
    if (activeCskh) document.querySelector('#team-subnav .pill[data-tab="nhansu"]')?.click();
  }

  // Phòng ban tính KPI theo task (không chia team) — bỏ luôn bộ lọc Team
  // (Backlog + Team & Nhân sự) và cột Team ở 2 bảng đó, vì không có ý
  // nghĩa. Cột Team ở BẢNG (task-table/member-table) được ẩn ngay trong
  // renderTasks()/renderMemberTable() (chạy lại mỗi khi đổi phòng ban) —
  // ở đây chỉ cần lo phần tiêu đề cột (không tự re-render theo dữ liệu).
  const filterTeamWrap = document.getElementById("filter-team-wrap");
  if (filterTeamWrap) filterTeamWrap.hidden = theoTask;
  syncTeamFilterVisibility();
  const taskTableTeamTh = document.getElementById("task-table-team-th");
  if (taskTableTeamTh) taskTableTeamTh.hidden = theoTask;
  const memberTableTeamTh = document.getElementById("member-table-team-th");
  if (memberTableTeamTh) memberTableTeamTh.hidden = theoTask;
  // Ẩn bộ lọc thì cũng bỏ luôn giá trị đang lọc (nếu có) — tránh lọc ngầm
  // theo team cũ mà người dùng không còn thấy/sửa được ở đâu nữa.
  if (theoTask) {
    if (state.taskFilters.team) {
      state.taskFilters.team = "";
      if (el.filterTeam) el.filterTeam.value = "";
    }
    if (state.memberFilterTeam) {
      state.memberFilterTeam = "";
      if (el.teamFilterTeam) el.teamFilterTeam.value = "";
    }
  }
}

// Bộ lọc "Team" ở Team & Nhân sự: ẩn khi phòng ban tính KPI theo task (không chia team) và ẩn ở tab
// Chấm công (dữ liệu Chấm công nhập từ file, không lọc theo team).
function syncTeamFilterVisibility() {
  const wrap = document.getElementById("team-filter-team-wrap");
  if (!wrap) return;
  const theoTask = homeCachTinhKpiTheoTask();
  const tab = document.querySelector("#team-subnav .pill.active")?.dataset.tab;
  wrap.hidden = theoTask || tab === "chamcong";
}

function openDeptPanel() {
  el.deptPanel.hidden = false;
  el.deptTrigger.setAttribute("aria-expanded", "true");
}
function closeDeptPanel() {
  el.deptPanel.hidden = true;
  el.deptTrigger.setAttribute("aria-expanded", "false");
  hideDeptTip();
}

el.deptTrigger.addEventListener("click", (e) => {
  e.stopPropagation();
  if (!state.userScope.all) return; // khoá — không mở panel chọn phòng khác
  if (el.deptPanel.hidden) openDeptPanel();
  else closeDeptPanel();
});
document.addEventListener("click", (e) => {
  if (!el.deptSwitcher.contains(e.target)) closeDeptPanel();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeDeptPanel();
});

// Bấm ra ngoài -> đóng mọi popover Lịch sử đánh giá đang mở.
document.addEventListener("click", (e) => {
  if (e.target.closest(".grade-hist-toggle") || e.target.closest(".grade-history-list")) return;
  document.querySelectorAll(".grade-history-list:not([hidden])").forEach((l) => (l.hidden = true));
  document.querySelectorAll(".grade-hist-toggle.open").forEach((b) => b.classList.remove("open"));
});

const REOPEN_LS_KEY = "backlog.reopenAfterDeptSwitch";

// Đổi phòng ban = tải lại TOÀN BỘ trang (như F5) để mọi màn hình/số liệu/chấm đỏ nạp lại đúng phòng mới, không sót
// phần nào còn dữ liệu của phòng cũ. Phòng đã chọn được lưu ở localStorage nên sau khi tải lại vẫn đúng phòng này; ghi
// nhớ thêm trang + tab con đang mở để quay lại đúng chỗ (xem restoreAfterDeptSwitch(), gọi cuối init ở 09-main.js).
async function selectDepartment(id) {
  closeDeptPanel();
  if (id === state.currentDepartmentId) return;
  try {
    localStorage.setItem(DEPT_LS_KEY, String(id));
    const navBtn = document.querySelector(".nav-item.active[data-page]");
    const page = navBtn?.dataset.page ?? "home";
    const tab = document.querySelector(`#page-${page} .chrome-tabs .pill.active`)?.dataset.tab ?? null;
    sessionStorage.setItem(REOPEN_LS_KEY, JSON.stringify({ page, tab }));
  } catch {}
  window.location.reload();
}

// Sau khi tải lại do đổi phòng ban: mở lại đúng trang + tab con đã đứng trước đó (1 lần).
function restoreAfterDeptSwitch() {
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(REOPEN_LS_KEY) || "null");
    sessionStorage.removeItem(REOPEN_LS_KEY);
  } catch {}
  if (!saved?.page) return;
  document.querySelector(`.nav-item[data-page="${saved.page}"]`)?.click();
  if (saved.tab) document.querySelector(`#page-${saved.page} .chrome-tabs .pill[data-tab="${saved.tab}"]`)?.click();
}

function formatDateInput(value) {
  return value ? value.slice(0, 10) : "";
}

function formatDateDisplay(value) {
  if (!value) return "";
  const [y, m, d] = value.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

// Toàn bộ lịch sử đánh giá của 1 task (kể cả các tháng trước khi nó là NV
// tồn) — nút "Lịch sử (N)" bung ra danh sách từng tháng.
function gradingEntries(t) {
  let past = [];
  try {
    past = t.grading_history ? JSON.parse(t.grading_history) : [];
  } catch {
    past = [];
  }
  const curLabel = state.periods.find((p) => p.id === t.period_id)?.label ?? "Tháng này";
  const entries = past.slice();
  if (t.cpo_danh_gia !== null || (t.cpo_comment && t.cpo_comment.trim())) {
    entries.push({
      period_label: curLabel,
      cpo_danh_gia: t.cpo_danh_gia,
      cpo_comment: t.cpo_comment,
      graded_at: t.cpo_graded_at,
      graded_by: t.cpo_graded_by,
    });
  }
  return { past, entries };
}

// mode: "percent" (cột % Đánh giá) hoặc "content" (cột Nội dung đánh giá).
function renderGradingHistory(t, mode) {
  const { past, entries } = gradingEntries(t);
  // Hiện nút Lịch sử khi có đánh giá của THÁNG TRƯỚC (không hiện ở ô chính),
  // hoặc khi có từ 2 lần đánh giá trở lên.
  if (past.length === 0 && entries.length <= 1) return "";

  const pct = (e) =>
    e.cpo_danh_gia !== null && e.cpo_danh_gia !== undefined ? e.cpo_danh_gia + "%" : "—";
  const rows = entries
    .map((e) =>
      mode === "percent"
        ? `<div><span class="gh-period">${escapeHtml(e.period_label)}</span> <b>${pct(e)}</b></div>`
        : `<div><span class="gh-period">${escapeHtml(e.period_label)}</span> <b>${pct(e)}</b>${
            e.cpo_comment ? " · " + escapeHtml(String(e.cpo_comment).replace(/\n/g, " ")) : ""
          }${e.graded_at ? ` <span class="muted"><svg class="icon" aria-hidden="true"><use href="icons.svg#i-clock"/></svg>${escapeHtml(fmtGradedAt(e.graded_at))}${e.graded_by ? " · " + escapeHtml(e.graded_by) : ""}</span>` : ""}</div>`,
    )
    .join("");
  const hid = `hist-${t.id}-${mode}`;
  // % Đánh giá: nút gọn ở góc trên TRÁI (góc phải đã có badge ↩). Nội dung
  // đánh giá: nút ở góc trên PHẢI.
  const btn =
    mode === "percent"
      ? `<button type="button" class="grade-hist-toggle mini left" data-hist-target="${hid}" title="Lịch sử đánh giá qua các tháng"><svg class="icon" aria-hidden="true"><use href="icons.svg#i-history"/></svg>${entries.length}</button>`
      : `<button type="button" class="grade-hist-toggle right" data-hist-target="${hid}" title="Lịch sử đánh giá qua các tháng">Lịch sử ${entries.length} ${svgIcon("i-chevron-down", "icon-caret")}</button>`;
  return `${btn}<div class="grade-history-list" id="${hid}" hidden>${rows}</div>`;
}

// Lịch sử cột Tiến độ — cùng cơ chế với renderGradingHistory ở trên (chỉ
// khác nguồn dữ liệu: tien_do_history thay vì grading_history, không có
// % Đánh giá/graded_at đi kèm).
function renderProgressHistory(t) {
  let past = [];
  try {
    past = t.tien_do_history ? JSON.parse(t.tien_do_history) : [];
  } catch {
    past = [];
  }
  const curLabel = state.periods.find((p) => p.id === t.period_id)?.label ?? "Tháng này";
  const entries = past.slice();
  if (t.tien_do && t.tien_do.trim()) {
    entries.push({ period_label: curLabel, tien_do: t.tien_do });
  }
  // Hiện nút Lịch sử khi có ghi của THÁNG TRƯỚC (không hiện ở ô chính), hoặc
  // khi có từ 2 lần ghi trở lên.
  if (past.length === 0 && entries.length <= 1) return "";

  const rows = entries
    .map(
      (e) =>
        `<div><span class="gh-period">${escapeHtml(e.period_label)}</span> ${
          e.tien_do ? escapeHtml(String(e.tien_do).replace(/\n/g, " ")) : "—"
        }</div>`,
    )
    .join("");
  const hid = `hist-${t.id}-tiendo`;
  const btn = `<button type="button" class="grade-hist-toggle right" data-hist-target="${hid}" title="Lịch sử Tiến độ qua các tháng">Lịch sử ${entries.length} ${svgIcon("i-chevron-down", "icon-caret")}</button>`;
  return `${btn}<div class="grade-history-list" id="${hid}" hidden>${rows}</div>`;
}

// "YYYY-MM-DD HH:MM:SS" -> "dd/mm/yyyy HH:MM:SS" (thời điểm chấm điểm).
function fmtGradedAt(value) {
  if (!value) return "";
  const s = String(value).replace("T", " ");
  const [datePart, timePart = ""] = s.split(" ");
  const [y, m, d] = datePart.split("-");
  if (!y || !m || !d) return String(value);
  return `${d}/${m}/${y} ${timePart.slice(0, 8)}`.trim();
}

// ---- Cảnh báo task (Backlog): chưa chấm điểm / quá deadline / sắp đến hạn ----

function todayDateOnly() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function parseTaskDeadline(deadline) {
  if (!deadline) return null;
  const [y, m, d] = deadline.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function isTaskNotGraded(t) {
  return t.trang_thai !== "Hủy" && t.khong_tinh_diem !== "Không tính điểm" && t.cpo_danh_gia === null;
}

// Task đã kết thúc (Hoàn thành / Hủy / Đóng) — không còn tính quá hạn / sắp đến hạn. So sánh sau khi
// chuẩn hoá Unicode + chữ thường: dữ liệu nhập từ Excel có thể là "Huỷ" (dấu đặt khác), "Đã hủy",
// "Đã hoàn thành", "Đóng"... — trước đây chỉ khớp đúng chuỗi "Hủy"/"Hoàn thành" nên task đã huỷ/đóng
// vẫn hiện "Quá hạn" ở Trang chủ.
const TASK_CLOSED_RE = /hủy|huỷ|hoàn thành|đóng|closed|done|cancel/;
function isTaskClosed(t) {
  return TASK_CLOSED_RE.test(String(t.trang_thai ?? "").normalize("NFC").toLowerCase());
}

function isTaskOverdue(t) {
  if (isTaskClosed(t)) return false;
  const deadline = parseTaskDeadline(t.deadline);
  if (!deadline) return false;
  return deadline < todayDateOnly();
}

function isTaskUpcomingDeadline(t) {
  if (isTaskClosed(t)) return false;
  const deadline = parseTaskDeadline(t.deadline);
  if (!deadline) return false;
  const today = todayDateOnly();
  const in5Days = new Date(today);
  in5Days.setDate(in5Days.getDate() + 5);
  return deadline >= today && deadline <= in5Days;
}

function renderTaskWarnings() {
  // Đếm trên danh sách đã lọc theo khung Tìm kiếm (Team/Trạng thái/Tag/Phân
  // loại/Tính chất/từ khóa) — KHÔNG theo chip nhắc việc đang bật (bấm chip
  // chỉ lọc bảng bên dưới, không làm sai lệch số đếm của các chip khác).
  const tasks = state.tasksAll.filter(taskMatchesSearchFilters);
  const noScoreCount = tasks.filter(isTaskNotGraded).length;
  const overdueCount = tasks.filter(isTaskOverdue).length;
  const upcomingCount = tasks.filter(isTaskUpcomingDeadline).length;
  // Task có ít nhất 1 nhân sự đang bị đánh dấu "Việc cần xử lý gấp" —
  // co_viec_xu_ly_gap tính sẵn ở BE (listTasks(), task.service.ts).
  const urgentCount = tasks.filter((t) => t.co_viec_xu_ly_gap).length;

  el.warningCountNoScore.textContent = String(noScoreCount);
  el.warningCountOverdue.textContent = String(overdueCount);
  el.warningCountUpcoming.textContent = String(upcomingCount);
  el.warningCountUrgent.textContent = String(urgentCount);

  el.warningChipNoScore.hidden = noScoreCount === 0;
  el.warningChipOverdue.hidden = overdueCount === 0;
  el.warningChipUpcoming.hidden = upcomingCount === 0;
  el.warningChipUrgent.hidden = urgentCount === 0;

  el.taskWarningsCard.hidden = noScoreCount === 0 && overdueCount === 0 && upcomingCount === 0 && urgentCount === 0;

  el.warningChipNoScore.classList.toggle("active", state.taskWarningFilter === "no-score");
  el.warningChipOverdue.classList.toggle("active", state.taskWarningFilter === "overdue");
  el.warningChipUpcoming.classList.toggle("active", state.taskWarningFilter === "upcoming");
  el.warningChipUrgent.classList.toggle("active", state.taskWarningFilter === "urgent");
}

function toggleTaskWarningFilter(key) {
  state.taskWarningFilter = state.taskWarningFilter === key ? "" : key;
  applyTaskFilters();
  renderTasks();
  renderTaskWarnings();
}

el.warningChipNoScore.addEventListener("click", () => toggleTaskWarningFilter("no-score"));
el.warningChipOverdue.addEventListener("click", () => toggleTaskWarningFilter("overdue"));
el.warningChipUpcoming.addEventListener("click", () => toggleTaskWarningFilter("upcoming"));
el.warningChipUrgent.addEventListener("click", () => toggleTaskWarningFilter("urgent"));

// ---- Periods ----

// Tháng mặc định: tháng THỰC TẾ (hôm nay) nếu đã được quản lý, không thì tháng mới nhất trong danh sách.
function defaultPeriodId() {
  const now = new Date();
  const currentReal = state.periods.find((p) => p.year === now.getFullYear() && p.month === now.getMonth() + 1);
  return (currentReal ?? state.periods[0])?.id ?? null;
}

function loadPeriods() {
  return withHomeRenderBatch(loadPeriodsInner);
}

async function loadPeriodsInner() {
  state.periods = await api("/api/periods");
  const optionsHtml = state.periods.map((p) => `<option value="${p.id}">${p.label}</option>`).join("");
  el.periodSelect.innerHTML = optionsHtml;
  el.teamPeriodSelect.innerHTML = optionsHtml;
  el.configTeamPeriod.innerHTML = optionsHtml;
  if (el.cbnvPeriodSelect) el.cbnvPeriodSelect.innerHTML = optionsHtml;
  if (el.gnvPeriodSelect) el.gnvPeriodSelect.innerHTML = optionsHtml;
  if (el.otPeriodSelect) el.otPeriodSelect.innerHTML = optionsHtml;
  if (el.otsumPeriodSelect) el.otsumPeriodSelect.innerHTML = optionsHtml;

  if (state.periods.length === 0) {
    state.currentPeriodId = null;
    renderEmpty();
    await loadTeams();
    await loadMembers();
    await loadComplianceRecords();
    await loadTrainingRecords();
    await loadSupportRecords();
    await loadEvaluationRecords();
    await loadAttendanceRecords();
    await refreshHomeFilters();
    await reloadOpenSummaryPlanTab();
    return;
  }

  if (!state.currentPeriodId || !state.periods.some((p) => p.id === state.currentPeriodId)) {
    // Mặc định chọn theo THÁNG THỰC TẾ (hôm nay) nếu tháng đó đã được quản
    // lý — VD đang quản lý 8-11/2026 và hôm nay là 10/10/2026 thì mở app
    // mặc định ở tháng 10/2026 (Trang chủ + Nhiệm vụ hiển thị theo). Hôm
    // nay rơi vào tháng chưa quản lý (hoặc trước tháng cũ nhất) thì giữ
    // behavior cũ: chọn tháng mới nhất trong danh sách. User vẫn đổi được
    // tay — mặc định chỉ áp khi chưa chọn hoặc tháng đã chọn bị xóa.
    const now = new Date();
    const currentReal = state.periods.find(
      (p) => p.year === now.getFullYear() && p.month === now.getMonth() + 1,
    );
    state.currentPeriodId = (currentReal ?? state.periods[0]).id;
  }
  el.periodSelect.value = String(state.currentPeriodId);
  el.teamPeriodSelect.value = String(state.currentPeriodId);
  el.configTeamPeriod.value = String(state.currentPeriodId);
  if (el.cbnvPeriodSelect) el.cbnvPeriodSelect.value = String(state.currentPeriodId);
  if (el.gnvPeriodSelect) el.gnvPeriodSelect.value = String(state.currentPeriodId);
  if (el.otPeriodSelect) el.otPeriodSelect.value = String(state.currentPeriodId);
  if (el.otsumPeriodSelect) el.otsumPeriodSelect.value = String(state.currentPeriodId);
  await loadTeams();
  await loadMembers();
  await loadComplianceRecords();
  await loadTrainingRecords();
  await loadSupportRecords();
  await loadEvaluationRecords();
  await loadAttendanceRecords();
  await refreshHomeFilters();
  await reloadOpenSummaryPlanTab();
}

// Bộ lọc "Tháng"/"Team" riêng ở trang Home — mặc định theo tháng đang chọn ở
// Backlog nhưng độc lập: đổi ở đây không ảnh hưởng phần còn lại của app.
async function refreshHomeFilters() {
  if (state.homePeriodId === null || !state.periods.some((p) => p.id === state.homePeriodId)) {
    state.homePeriodId = state.currentPeriodId;
    state.homeTeamFilter = "";
  }
  const optionsHtml = state.periods.map((p) => `<option value="${p.id}">${p.label}</option>`).join("");
  el.homeFilterPeriod.innerHTML = optionsHtml;
  if (state.homePeriodId) el.homeFilterPeriod.value = String(state.homePeriodId);
  await refreshHomeForPeriod(state.homePeriodId);
}

// Phòng ban hiện tại tính KPI trực tiếp theo task (không chia team)?
function homeCachTinhKpiTheoTask() {
  const dept = state.departments.find((d) => d.id === state.currentDepartmentId);
  return dept?.cach_tinh_kpi === "theo_task";
}

async function loadHomeKpiTheoTask(periodId) {
  if (!periodId || !homeCachTinhKpiTheoTask()) {
    state.homeKpiTheoTask = [];
    return;
  }
  state.homeKpiTheoTask = await api(`/api/kpi-theo-task?period_id=${periodId}${deptParam()}`);
}

// ---- Vẽ lại Trang chủ: chỉ khi đang mở, và gom nhiều lần thành 1 ----
// Mỗi lần vẽ Trang chủ gọi thêm API (Việc đang treo, Việc cần xử lý gấp, KPI
// theo task). Trước đây mọi loadTeams/loadTasks/loadMembers ở trang KHÁC cũng
// vẽ lại Trang chủ dù nó đang ẩn -> gọi API thừa. Giờ: Trang chủ ẩn thì bỏ qua
// (bấm vào Trang chủ luôn gọi refreshHomeForPeriod nên không bị dữ liệu cũ);
// trong withHomeRenderBatch (khởi động, đổi tháng) chỉ vẽ 1 lần ở cuối.
let homeRenderSuspend = 0;
let homeRenderPending = false;

function isHomeVisible() {
  const page = document.getElementById("page-home");
  return !!page && !page.hidden;
}

async function renderHomeNow() {
  await loadHomeKpiTheoTask(state.homePeriodId);
  populateHomeTeamFilterOptions();
  renderHomeDashboard();
}

function requestHomeRender() {
  if (!isHomeVisible()) return Promise.resolve();
  if (homeRenderSuspend > 0) {
    homeRenderPending = true;
    return Promise.resolve();
  }
  return renderHomeNow();
}

async function withHomeRenderBatch(fn) {
  homeRenderSuspend++;
  try {
    return await fn();
  } finally {
    homeRenderSuspend--;
    if (homeRenderSuspend === 0 && homeRenderPending) {
      homeRenderPending = false;
      renderHomeNow().catch((err) => showToast(err.message));
    }
  }
}

// Kế hoạch tổng hợp: chỉ nạp lại tab ĐANG MỞ, và chỉ khi trang đang hiện —
// vào trang/đổi tab đã tự nạp dữ liệu của tab đó (05-cskh.js), không cần tải
// sẵn cả 4 bảng (CBNV, GNV, Làm thêm giờ, Tổng hợp làm thêm giờ) mỗi lần
// khởi động hoặc đổi tháng ở trang khác.
async function reloadOpenSummaryPlanTab() {
  const page = document.getElementById("page-summary-plan");
  if (!page || page.hidden) return;
  const tab = document.querySelector("#summary-plan-subnav .pill.active")?.dataset.tab;
  const loaders = {
    overtime: typeof loadOvertime === "function" ? loadOvertime : null,
    otsum: typeof loadOvertimeSummary === "function" ? loadOvertimeSummary : null,
    cbnv: typeof loadCbnvXepLoai === "function" ? loadCbnvXepLoai : null,
    gnv: typeof loadGnv === "function" ? loadGnv : null,
  };
  await loaders[tab]?.();
}

async function refreshHomeForPeriod(periodId) {
  if (!periodId) {
    state.homeTeams = [];
    state.homeMembers = [];
    state.homeTasks = [];
    state.homeComplianceRecords = [];
    state.homeAttendanceRecords = [];
    state.homeWorkRuleOverrideNames = new Set();
    state.homeSupportRecords = [];
    state.homeTrainingRecords = [];
    state.homeEvaluationRecords = [];
    state.homeKpiTheoTask = [];
  } else if (periodId === state.currentPeriodId) {
    state.homeTeams = state.teams;
    state.homeMembers = state.members;
    state.homeTasks = state.tasksAll;
    state.homeComplianceRecords = state.complianceRecords;
    state.homeAttendanceRecords = state.attendanceRecords;
    state.homeWorkRuleOverrideNames = state.workRuleOverrideNames;
    state.homeSupportRecords = state.supportRecords;
    state.homeTrainingRecords = state.trainingRecords;
    state.homeEvaluationRecords = state.evaluationRecords;
  } else {
    const [teams, members, tasks, compliance, attendance, workRuleOverrides, support, training, evaluation] = await Promise.all([
      api(`/api/teams?period_id=${periodId}${deptParam()}`),
      api(`/api/members?period_id=${periodId}${deptParam()}`),
      api(`/api/periods/${periodId}/tasks`),
      api(`/api/compliance-records?period_id=${periodId}${deptParam()}`),
      api(`/api/attendance-records?period_id=${periodId}${deptParam()}`),
      api(`/api/noiquy-overrides?period_id=${periodId}`),
      api(`/api/support-records?period_id=${periodId}${deptParam()}`),
      api(`/api/training-records?period_id=${periodId}${deptParam()}`),
      api(`/api/danh-gia-records?period_id=${periodId}${deptParam()}`),
    ]);
    state.homeTeams = teams;
    state.homeMembers = members;
    state.homeTasks = tasks;
    state.homeComplianceRecords = compliance;
    state.homeAttendanceRecords = attendance.rows;
    state.homeWorkRuleOverrideNames = new Set(workRuleOverrides.map((o) => o.member_name));
    state.homeSupportRecords = support;
    state.homeTrainingRecords = training;
    state.homeEvaluationRecords = evaluation;
  }
  await requestHomeRender();
}

function populateHomeTeamFilterOptions() {
  if (!el.homeFilterTeam) return;
  if (state.homeTeamFilter && !state.homeTeams.some((t) => t.name === state.homeTeamFilter)) {
    state.homeTeamFilter = "";
  }
  el.homeFilterTeam.innerHTML = [`<option value="">Tất cả team</option>`]
    .concat(state.homeTeams.map((t) => `<option value="${t.name}">${t.name}</option>`))
    .join("");
  el.homeFilterTeam.value = state.homeTeamFilter;
}

// Khi tháng/team/nhân sự/task của tháng ĐANG XEM Ở HOME đổi (CRUD ở các
// trang khác cho cùng tháng đó), đồng bộ lại dữ liệu Home mà không cần gọi
// lại API (đã có sẵn state.teams/state.members/state.tasksAll mới nhất).
function syncHomeFromCurrentIfNeeded() {
  if (state.homePeriodId && state.homePeriodId === state.currentPeriodId) {
    state.homeTeams = state.teams;
    state.homeMembers = state.members;
    state.homeTasks = state.tasksAll;
    state.homeComplianceRecords = state.complianceRecords;
    state.homeAttendanceRecords = state.attendanceRecords;
    state.homeWorkRuleOverrideNames = state.workRuleOverrideNames;
    state.homeSupportRecords = state.supportRecords;
    state.homeTrainingRecords = state.trainingRecords;
    state.homeEvaluationRecords = state.evaluationRecords;
    requestHomeRender().catch((err) => showToast(err.message));
  }
}

el.homeFilterPeriod?.addEventListener("change", async () => {
  state.homePeriodId = Number(el.homeFilterPeriod.value);
  state.homeTeamFilter = "";
  await refreshHomeForPeriod(state.homePeriodId);
});

el.homeFilterTeam?.addEventListener("change", () => {
  state.homeTeamFilter = el.homeFilterTeam.value;
  renderHomeDashboard();
});

el.createPeriodBtn.addEventListener("click", async () => {
  const year = Number(el.newYear.value) || today().getFullYear();
  const month = Number(el.newMonth.value) || today().getMonth() + 1;
  try {
    const period = await api("/api/periods", {
      method: "POST",
      body: JSON.stringify({ year, month }),
    });
    state.currentPeriodId = period.id;
    await loadPeriods();
    showToast(`Đã tạo ${period.label}.`, "success");
  } catch (err) {
    showToast(err.message);
  }
});

// Đổi tháng đang chọn — dùng chung cho 3 ô: "Chọn tháng" (Backlog), "Tháng"
// (Team & Nhân sự) và "Đang khai báo cho tháng" (Cấu hình → Team). Đổi ở đâu
// cũng đồng bộ cả ba và nạp lại toàn bộ dữ liệu theo tháng.
function switchPeriod(newId) {
  return withHomeRenderBatch(() => switchPeriodInner(newId));
}

async function switchPeriodInner(newId) {
  state.currentPeriodId = Number(newId);
  const v = String(state.currentPeriodId);
  el.periodSelect.value = v;
  el.teamPeriodSelect.value = v;
  el.configTeamPeriod.value = v;
  if (el.cbnvPeriodSelect) el.cbnvPeriodSelect.value = v;
  if (el.gnvPeriodSelect) el.gnvPeriodSelect.value = v;
  if (el.otPeriodSelect) el.otPeriodSelect.value = v;
  if (el.otsumPeriodSelect) el.otsumPeriodSelect.value = v;
  await loadTeams();
  await loadMembers();
  await loadComplianceRecords();
  await loadTrainingRecords();
  await loadSupportRecords();
  await loadEvaluationRecords();
  await loadAttendanceRecords();
  // CBNV/GNV/Làm thêm giờ cũng theo "Tháng theo dõi" — nạp lại tab đang mở
  // (các tab khác tự nạp khi người dùng chuyển sang).
  await reloadOpenSummaryPlanTab();
}

el.periodSelect.addEventListener("change", () => switchPeriod(el.periodSelect.value));
el.teamPeriodSelect.addEventListener("change", () => switchPeriod(el.teamPeriodSelect.value));
el.cbnvPeriodSelect?.addEventListener("change", () => switchPeriod(el.cbnvPeriodSelect.value));
el.gnvPeriodSelect?.addEventListener("change", () => switchPeriod(el.gnvPeriodSelect.value));
el.otPeriodSelect?.addEventListener("change", () => switchPeriod(el.otPeriodSelect.value));
el.otsumPeriodSelect?.addEventListener("change", () => switchPeriod(el.otsumPeriodSelect.value));
el.configTeamPeriod.addEventListener("change", () => switchPeriod(el.configTeamPeriod.value));

el.deletePeriodBtn.addEventListener("click", async () => {
  if (!state.currentPeriodId) {
    showToast("Chưa có tháng nào để xóa.");
    return;
  }
  const period = state.periods.find((p) => p.id === state.currentPeriodId);
  const label = period?.label ?? "tháng này";
  if (!await confirmDialog(`Xóa ${label}? Toàn bộ task và dữ liệu CSKH (Sự cố, Hỗ trợ ticket, Tỉ lệ khởi tạo) của tháng này sẽ bị xóa vĩnh viễn.`)) {
    return;
  }
  try {
    await api(`/api/periods/${state.currentPeriodId}`, { method: "DELETE" });
    state.currentPeriodId = null;
    await Promise.all([loadPeriods(), loadIncidents(), loadTickets(), loadCreationRates()]);
    showToast(`Đã xóa ${label}.`, "success");
  } catch (err) {
    showToast(err.message);
  }
});

// ---- Teams ----
// `state.teams` là danh sách team của đúng tháng backlog đang chọn
// (state.currentPeriodId) — gắn theo period giống nhân sự, tải lại mỗi khi
// đổi tháng. Task chọn team từ danh sách này (dropdown) thay vì gõ tự do.

async function loadTeams() {
  if (!state.currentPeriodId) {
    state.teams = [];
    state.currentTeam = "";
    state.currentTeamId = null;
    renderTeamList();
    renderFilterTeamOptions();
    renderMemberTeamFilter();
    renderCriteria();
    syncHomeFromCurrentIfNeeded();
    await loadTasks();
    return;
  }
  state.teams = await api(`/api/teams?period_id=${state.currentPeriodId}${deptParam()}`);

  const stillExists = state.teams.find((t) => t.name === state.currentTeam);
  if (stillExists) {
    state.currentTeamId = stillExists.id;
  } else {
    state.currentTeam = state.teams[0]?.name ?? "";
    state.currentTeamId = state.teams[0]?.id ?? null;
  }

  if (state.memberFilterTeam && !state.teams.some((t) => t.name === state.memberFilterTeam)) {
    state.memberFilterTeam = "";
  }

  renderTeamList();
  renderFilterTeamOptions();
  renderMemberTeamFilter();
  renderCriteria();
  syncHomeFromCurrentIfNeeded();
  await loadTasks();
}

el.teamForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = el.newTeamName.value.trim();
  if (!name) {
    showToast("Vui lòng nhập tên team.");
    return;
  }
  if (!state.currentPeriodId) {
    showToast("Hãy chọn một tháng backlog trước.");
    return;
  }
  try {
    await api("/api/teams", {
      method: "POST",
      body: JSON.stringify({ name, period_id: state.currentPeriodId, department_id: state.currentDepartmentId ?? undefined }),
    });
    el.newTeamName.value = "";
    await loadTeams();
    showToast(`Đã thêm team ${name}.`, "success");
  } catch (err) {
    showToast(err.message);
  }
});

// Danh sách team đã khai báo (trang Team & Nhân sự) — click vào tên team để
// chọn làm team mặc định khi tạo nhân sự/sự cố/ticket/tỉ lệ khởi tạo mới;
// click "×" để xóa team.
function renderTeamList() {
  el.teamEmpty.hidden = state.teams.length > 0;
  if (state.currentPeriodId != null) el.configTeamPeriod.value = String(state.currentPeriodId);
  const dept = state.departments.find((d) => d.id === state.currentDepartmentId);
  el.configTeamDept.textContent = dept ? dept.name : "—";
  el.teamList.innerHTML = state.teams
    .map(
      (t) =>
        `<span class="pill${state.currentTeam === t.name ? " active" : ""}" data-id="${t.id}" data-team="${t.name}">${t.name}<span class="pill-x" data-id="${t.id}" title="Xóa team">×</span></span>`,
    )
    .join("");
  el.teamList.querySelectorAll(".pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      state.currentTeam = pill.dataset.team;
      state.currentTeamId = Number(pill.dataset.id);
      renderTeamList();
    });
  });
  el.teamList.querySelectorAll(".pill-x").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!await confirmDialog("Xóa team này? (task đã nhập với team này sẽ được giữ nguyên, nhân sự của team sẽ bị xóa)")) return;
      try {
        await api(`/api/teams/${btn.dataset.id}`, { method: "DELETE" });
        await loadTeams();
        await loadMembers();
        showToast("Đã xóa team.", "success");
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

// Dropdown "Team" trong bộ lọc Danh sách task (trang Backlog).
function renderFilterTeamOptions() {
  const options = [`<option value="">Team: Tất cả</option>`]
    .concat(state.teams.map((t) => `<option value="${escapeHtml(t.name)}">${escapeHtml(t.name)}</option>`))
    .join("");
  el.filterTeam.innerHTML = options;
  if (!state.teams.some((t) => t.name === state.taskFilters.team)) {
    state.taskFilters.team = "";
  }
  el.filterTeam.value = state.taskFilters.team;
}

// Dropdown "Phân loại" trong bộ lọc Danh sách task (trang Backlog) — lấy
// theo danh mục Phân loại ở Cấu hình, cộng thêm "Nhiệm vụ tồn" (giá trị hệ
// thống tự gắn, không nằm trong danh mục) để vẫn lọc được.
function renderFilterNatureOptions() {
  const options = [`<option value="">Phân loại: Tất cả</option>`]
    .concat(state.categoryOptions.map((p) => `<option value="${escapeHtml(p.ten_phan_loai)}">${escapeHtml(p.ten_phan_loai)}</option>`))
    .concat([`<option value="Nhiệm vụ tồn">Nhiệm vụ tồn</option>`])
    .join("");
  el.filterNature.innerHTML = options;
  el.filterNature.value = state.taskFilters.nature;
}

// Dropdown "Tag" trong bộ lọc Danh sách task (trang Backlog) — lấy theo danh
// mục Tag ở Cấu hình.
function renderFilterTagOptions() {
  const options = [`<option value="">Tag: Tất cả</option>`]
    .concat(state.tags.map((t) => `<option value="${escapeHtml(t.ten_tag)}">${escapeHtml(t.ten_tag)}</option>`))
    .join("");
  el.filterTag.innerHTML = options;
  el.filterTag.value = state.taskFilters.tag;
}

el.filterNature.addEventListener("change", () => {
  state.taskFilters.nature = el.filterNature.value;
  applyTaskFilters();
  renderTasks();
  renderTaskWarnings();
});
el.filterExcludedFromScore.addEventListener("change", () => {
  state.taskFilters.excludedFromScore = el.filterExcludedFromScore.value;
  applyTaskFilters();
  renderTasks();
  renderTaskWarnings();
});
el.filterTeam.addEventListener("change", () => {
  state.taskFilters.team = el.filterTeam.value;
  applyTaskFilters();
  renderTasks();
  renderTaskWarnings();
});
el.filterStatus.addEventListener("change", () => {
  state.taskFilters.status = el.filterStatus.value;
  applyTaskFilters();
  renderTasks();
  renderTaskWarnings();
});
el.filterTag.addEventListener("change", () => {
  state.taskFilters.tag = el.filterTag.value;
  applyTaskFilters();
  renderTasks();
  renderTaskWarnings();
});
el.taskSearch.addEventListener("input", () => {
  state.taskSearch = el.taskSearch.value;
  applyTaskFilters();
  renderTasks();
  renderTaskWarnings();
});

// Bấm vào 1 dòng (ngoài checkbox/nút/ô nhập) -> CHỈ tô nổi bật dòng đó
// (user xác nhận: KHÔNG mở popup Sửa khi bấm vào dòng — popup chỉ mở khi
// nhấn nút "Sửa"), giúp dễ theo dõi khi bảng nhiều cột phải cuộn ngang.
// Đăng ký 1 lần trên tbody (không mất khi renderTasks() vẽ lại nội dung).
el.taskTbody.addEventListener("click", (e) => {
  if (e.target.closest("button, a, input, select, textarea, label")) return;
  const tr = e.target.closest("tr");
  if (!tr || !tr.parentElement) return;
  const wasOn = tr.classList.contains("row-highlighted");
  el.taskTbody.querySelectorAll("tr.row-highlighted").forEach((r) => r.classList.remove("row-highlighted"));
  if (!wasOn) tr.classList.add("row-highlighted");
});

// Điều kiện lọc từ khung Tìm kiếm (Phân loại/Tính chất/Team/Trạng thái/Tag +
// từ khóa) — dùng chung cho bảng task và 4 chip nhắc việc (số đếm trên chip
// theo đúng bộ lọc đang chọn, KHÔNG gồm chính chip đang bật).
function taskMatchesSearchFilters(t) {
  const { nature, excludedFromScore, team, status, tag } = state.taskFilters;
  const term = state.taskSearch.trim().toLowerCase();
  if (team && t.team !== team) return false;
  if (status && t.trang_thai !== status) return false;
  if (tag && t.tag !== tag) return false;
  if (excludedFromScore === "Đã chuyển" && !t.da_chuyen_thang) return false;
  if (excludedFromScore === "Không tính điểm" && t.khong_tinh_diem !== "Không tính điểm") return false;
  if (nature) {
    const items = (t.tinh_chat ?? "").split(",").map((v) => v.trim());
    if (!items.includes(nature)) return false;
  }
  if (term) {
    const haystack = [t.nhiem_vu, t.dod, t.team, t.tag, t.tinh_chat, t.nvtt, t.tien_do, t.cpo_comment]
      .filter(Boolean)
      .join(" \n ")
      .toLowerCase();
    if (!haystack.includes(term)) return false;
  }
  return true;
}

function applyTaskFilters() {
  state.tasks = state.tasksAll.filter((t) => {
    if (!taskMatchesSearchFilters(t)) return false;
    if (state.taskWarningFilter === "no-score" && !isTaskNotGraded(t)) return false;
    if (state.taskWarningFilter === "overdue" && !isTaskOverdue(t)) return false;
    if (state.taskWarningFilter === "upcoming" && !isTaskUpcomingDeadline(t)) return false;
    if (state.taskWarningFilter === "urgent" && !t.co_viec_xu_ly_gap) return false;
    return true;
  });
  taskPagination.reset();
}

