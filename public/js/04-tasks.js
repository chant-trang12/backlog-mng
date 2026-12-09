// ---- Tasks ----

// ---- Cấu hình cột hiển thị ở bảng Danh sách nhiệm vụ ----
// Bảng có 14 cột dữ liệu nên rất dài theo chiều ngang — cho người dùng tự
// chọn ẩn cột nào không cần xem, lưu riêng theo máy/trình duyệt (localStorage,
// KHÔNG lưu server) vì đây chỉ là tuỳ chọn hiển thị cá nhân, không phải dữ
// liệu nghiệp vụ. Cột checkbox, "Nhiệm vụ" (tên task — cần thấy để biết
// đang xem dòng nào) và cột hành động (Sửa/Xoá...) không cho ẩn.
const TASK_TOGGLEABLE_COLUMNS = [
  { key: "stt", label: "STT" },
  { key: "tag", label: "Tag" },
  { key: "phan_loai", label: "Phân loại" },
  { key: "team", label: "Team" },
  { key: "dod", label: "DoD (Tiêu chí hoàn thành)" },
  { key: "deadline", label: "Deadline" },
  { key: "hoan_thanh", label: "% Hoàn thành" },
  { key: "trang_thai", label: "Trạng thái" },
  { key: "dau_moi_phoi_hop", label: "Đầu mối phối hợp" },
  { key: "tien_do", label: "Tiến độ" },
  { key: "tinh_chat", label: "Tính chất" },
  { key: "danh_gia_phan_tram", label: "Điểm" },
  { key: "danh_gia_noi_dung", label: "Nội dung đánh giá" },
];
const TASK_COL_LS_KEY = "backlog.taskColumns.hiddenV2";
// Mặc định chỉ hiện các cột như bản thiết kế; cột còn lại bật lại ở "Cột hiển thị".
const TASK_DEFAULT_HIDDEN = ["trang_thai", "dau_moi_phoi_hop", "tien_do", "tinh_chat", "danh_gia_noi_dung"];

function loadHiddenTaskColumns() {
  try {
    const raw = localStorage.getItem(TASK_COL_LS_KEY);
    const arr = raw ? JSON.parse(raw) : TASK_DEFAULT_HIDDEN;
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    // localStorage có thể bị chặn (chế độ ẩn danh, site data bị khoá) —
    // bỏ qua, chỉ mất tuỳ chọn ẩn cột đã lưu trước đó trên máy này.
    return new Set();
  }
}

function saveHiddenTaskColumns() {
  try {
    localStorage.setItem(TASK_COL_LS_KEY, JSON.stringify([...state.hiddenTaskColumns]));
  } catch {
    // Không lưu được thì bỏ qua — tuỳ chọn vẫn áp dụng cho phiên hiện tại,
    // chỉ không nhớ lại cho lần sau.
  }
}

function isTaskColHidden(key) {
  return state.hiddenTaskColumns.has(key);
}

// Đồng bộ thuộc tính hidden của các <th> tiêu đề theo đúng tuỳ chọn đã lưu
// — header là markup tĩnh (không render lại theo state.tasks như tbody) nên
// cần hàm riêng, gọi lúc khởi động trang (xem initTaskColumnMenu) và mỗi
// lần vẽ lại bảng (renderTasks) để không bị ghi đè bởi lý do ẩn cột Team
// khác (KPI tính theo task — applyDeptModeSidebarNav).
function applyTaskColumnHeaderVisibility() {
  TASK_TOGGLEABLE_COLUMNS.forEach(({ key }) => {
    const th = document.querySelector(`#task-table thead [data-col="${key}"]`);
    if (!th) return;
    th.hidden = isTaskColHidden(key) || (key === "team" && homeCachTinhKpiTheoTask());
  });
}

function renderTaskColMenu() {
  el.taskColMenuList.innerHTML = TASK_TOGGLEABLE_COLUMNS.map(
    ({ key, label }) => `
    <label class="col-menu-item">
      <input type="checkbox" class="task-col-checkbox" data-col-key="${key}" ${isTaskColHidden(key) ? "" : "checked"} />
      ${label}
    </label>`,
  ).join("");
  el.taskColMenuList.querySelectorAll(".task-col-checkbox").forEach((checkbox) => {
    checkbox.addEventListener("change", (e) => {
      const key = e.target.dataset.colKey;
      if (e.target.checked) state.hiddenTaskColumns.delete(key);
      else state.hiddenTaskColumns.add(key);
      saveHiddenTaskColumns();
      renderTasks();
    });
  });
}

function openTaskColMenu() {
  renderTaskColMenu();
  el.taskColMenu.hidden = false;
  el.taskColMenuBtn.setAttribute("aria-expanded", "true");
}

function closeTaskColMenu() {
  el.taskColMenu.hidden = true;
  el.taskColMenuBtn.setAttribute("aria-expanded", "false");
}

function initTaskColumnMenu() {
  state.hiddenTaskColumns = loadHiddenTaskColumns();
  applyTaskColumnHeaderVisibility();

  el.taskColMenuBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (el.taskColMenu.hidden) openTaskColMenu();
    else closeTaskColMenu();
  });
  document.addEventListener("click", (e) => {
    if (!el.taskColMenu.hidden && !el.taskColMenuWrap.contains(e.target)) closeTaskColMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeTaskColMenu();
  });
  el.taskColMenuReset.addEventListener("click", () => {
    state.hiddenTaskColumns.clear();
    saveHiddenTaskColumns();
    applyTaskColumnHeaderVisibility();
    renderTaskColMenu();
    renderTasks();
  });
}
initTaskColumnMenu();

async function loadTasks() {
  if (!state.currentPeriodId) {
    state.tasksAll = [];
    state.tasks = [];
    renderTasks();
    renderTaskWarnings();
    syncHomeFromCurrentIfNeeded();
    return;
  }
  state.tasksAll = await api(`/api/periods/${state.currentPeriodId}/tasks?_=1${deptParam()}`);
  const taskIds = new Set(state.tasksAll.map((t) => t.id));
  state.selectedTaskIds.forEach((id) => {
    if (!taskIds.has(id)) state.selectedTaskIds.delete(id);
  });
  applyTaskFilters();
  renderTasks();
  renderTaskWarnings();
  syncHomeFromCurrentIfNeeded();
}

function renderEmpty() {
  el.taskTbody.innerHTML = "";
  el.emptyState.hidden = false;
}

// Liên kết "Xin Hủy nhiệm vụ" ↔ nhiệm vụ thay thế — hiển thị TÁCH BIỆT với
// DoD (không chèn vào DoD, DoD luôn là nội dung thật, sửa/xóa tự do bình
// thường — xem updateTask, task.service.ts), gắn ở cột "Nhiệm vụ" cho dễ
// thấy ngay. 2 chiều độc lập (1 task có thể vừa là thay thế cho task A, vừa
// sau đó bị chính nó hủy/thay bởi task B — hiện đủ cả 2 note nếu có):
// - thay_cho_task_id: task NÀY là bản thay thế cho 1 task đã hủy trước đó.
// - thay_the_task_id: task NÀY đã hủy và được 1 task khác thay thế.
// - Hủy SỚM (trong 1/4 đầu thời gian mục tiêu) không bắt khai task thay thế
//   nên không có thay_the_task_id — vẫn cần 1 note báo đã hủy, không để
//   trống khác hẳn các task Hủy có thay thế.
function renderReplacementInfoNote(t) {
  let html = "";
  if (t.thay_cho_task_id) {
    const original = state.tasksAll.find((x) => x.id === t.thay_cho_task_id);
    if (original) {
      html += `<div class="auto-cancel-note">Thay thế cho nhiệm vụ đã hủy: "${escapeHtml(original.nhiem_vu)}".</div>`;
    }
  }
  if (t.thay_the_task_id) {
    const replacement = state.tasksAll.find((x) => x.id === t.thay_the_task_id);
    if (replacement) {
      html += `<div class="auto-cancel-note">Đã được thay thế bởi nhiệm vụ: "${escapeHtml(replacement.nhiem_vu)}".</div>`;
    }
  } else if (t.trang_thai === "Hủy") {
    html += `<div class="auto-cancel-note auto-cancel-note-huy">Nhiệm vụ đã Xin hủy.</div>`;
  }
  return html;
}

function renderTasks() {
  el.emptyState.hidden = state.periods.length !== 0;
  // Phòng ban tính KPI theo task (không chia team) — ẩn cột Team (tiêu đề
  // đã ẩn ở applyDeptModeSidebarNav, ở đây ẩn từng ô). Đồng bộ lại tiêu đề
  // theo đúng 2 lý do ẩn cột Team (KPI theo task + tuỳ chọn người dùng ở
  // menu "Cột hiển thị") mỗi lần vẽ bảng — xem applyTaskColumnHeaderVisibility().
  const hideTeamColumn = homeCachTinhKpiTheoTask();
  applyTaskColumnHeaderVisibility();
  // colCount tính động theo đúng số cột tiêu đề ĐANG hiện (đã áp dụng cả 2
  // lý do ẩn ở trên) — để 2 dòng "trống"/"không khớp bộ lọc" bên dưới luôn
  // colspan đúng, không cần cộng trừ thủ công mỗi khi thêm/ẩn cột.
  const colCount = document.querySelectorAll("#task-table thead th:not([hidden])").length;
  const visibleCountEl = document.getElementById("task-visible-count");
  if (visibleCountEl) visibleCountEl.textContent = String(state.tasks.length);
  if (state.tasksAll.length === 0) {
    el.taskTbody.innerHTML = `<tr><td colspan="${colCount}" class="muted" style="text-align:center;padding:16px">Chưa có task nào trong tháng này.</td></tr>`;
    updateTaskSelectionUI();
    taskPagination.slice(state.tasks);
    return;
  }
  if (state.tasks.length === 0) {
    el.taskTbody.innerHTML = `<tr><td colspan="${colCount}" class="muted" style="text-align:center;padding:16px">Không có task nào khớp bộ lọc.</td></tr>`;
    updateTaskSelectionUI();
    taskPagination.slice(state.tasks);
    return;
  }

  const pageItems = taskPagination.slice(state.tasks);
  // STT hiển thị = vị trí dòng trong danh sách ĐANG XEM (đã lọc + phân
  // trang), không phải tasks.stt lưu DB — khớp đúng cách bảng Yêu cầu tính
  // năng/Roadmap đang làm (pageStart + i + 1). tasks.stt vẫn giữ nguyên ở
  // DB (dùng cho thứ tự sắp xếp + cột STT khi Xuất Excel cả tháng, không
  // qua bộ lọc/phân trang của màn hình này) — chỉ đổi CÁCH HIỂN THỊ ở đây,
  // để STT luôn liên tục 1,2,3... dù đang lọc hay vừa xóa 1 dòng (trước đây
  // hiện thẳng tasks.stt nên lọc/xóa xong vẫn thấy STT bị hở số).
  const pageStart = (taskPagination.page - 1) * taskPagination.pageSize;

  const colHidden = (key) => (isTaskColHidden(key) || (key === "team" && hideTeamColumn) ? "hidden" : "");
  el.taskTbody.innerHTML = pageItems
    .map((t, i) => {
      const statusClass = STATUS_CLASS[t.trang_thai] || "status-default";
      // Task có nhân sự đang bị đánh dấu "Việc cần xử lý gấp" -> tô nền
      // hàng để nổi bật ngay trong danh sách, không cần bấm lọc ở banner
      // cảnh báo phía trên mới thấy (user yêu cầu, kèm gợi ý màu nền).
      const urgentRowClass = t.co_viec_xu_ly_gap ? " task-row-urgent" : "";
      return `
    <tr data-id="${t.id}" class="${urgentRowClass.trim()}" title="${t.co_viec_xu_ly_gap ? "Có nhân sự đang bị đánh dấu Việc cần xử lý gấp" : ""}">
      <td><input type="checkbox" class="task-row-checkbox" ${state.selectedTaskIds.has(t.id) ? "checked" : ""} /></td>
      <td data-col="stt" ${colHidden("stt")}>${pageStart + i + 1}</td>
      <td data-col="tag" ${colHidden("tag")}>${t.tag ? `<span ${tagBadgeAttrs(t.tag)}>${escapeHtml(t.tag)}</span>` : ""}</td>
      <td data-col="phan_loai" ${colHidden("phan_loai")}>${renderNatureBadges(t.tinh_chat)}</td>
      <td data-col="team" ${colHidden("team")}><span class="status-badge ${teamColorClass(t.team)}">${escapeHtml(t.team)}</span></td>
      <td class="tk-cell-title"><div class="tk-task-name">${escapeHtml(t.nhiem_vu)}</div><div class="tk-task-sub"><span>${escapeHtml(t.trang_thai)}</span>${t.co_viec_xu_ly_gap ? `<span class="tk-urgent-chip">${svgIcon("i-flame")}Gấp</span>` : ""}</div>${renderReplacementInfoNote(t)}</td>
      <td data-col="dod" ${colHidden("dod")}>${t.dod ? `<div class="tk-dod">${escapeHtml(t.dod)}</div>${`<button type="button" class="tk-dod-toggle"><span>Xem chi tiết DOD</span>${svgIcon("i-arrow-up-right")}</button>`}` : ""}</td>
      <td data-col="deadline" ${colHidden("deadline")}><div class="tk-deadline ${isTaskOverdue(t) ? "is-overdue" : isTaskUpcomingDeadline(t) ? "is-soon" : ""}">${formatDateDisplay(t.deadline)}</div>${isTaskOverdue(t) ? `<span class="tk-chip tk-chip-overdue">Quá hạn</span>` : isTaskUpcomingDeadline(t) ? `<span class="tk-chip tk-chip-soon">Sắp đến hạn</span>` : ""}</td>
      <td data-col="hoan_thanh" ${colHidden("hoan_thanh")}>
        <span class="tk-pct ${t.phan_tram_hoan_thanh >= 100 ? "is-done" : t.phan_tram_hoan_thanh > 0 ? "is-doing" : ""}">${t.phan_tram_hoan_thanh}%</span><span class="progress-bar"><span class="${t.phan_tram_hoan_thanh >= 100 ? "tk-fill-done" : t.phan_tram_hoan_thanh >= 50 ? "tk-fill-blue" : isTaskOverdue(t) ? "tk-fill-amber" : "tk-fill-slate"}" style="width:${Math.min(100, Math.max(0, t.phan_tram_hoan_thanh))}%"></span></span>
      </td>
      <td data-col="trang_thai" ${colHidden("trang_thai")}><span class="status-badge ${statusClass}">${escapeHtml(t.trang_thai)}</span></td>
      <td data-col="dau_moi_phoi_hop" ${colHidden("dau_moi_phoi_hop")}>${escapeHtml(t.dau_moi_phoi_hop)}</td>
      <td data-col="tien_do" ${colHidden("tien_do")}>
        ${escapeHtmlBr(t.tien_do)}
        ${renderProgressHistory(t)}
      </td>
      <td data-col="tinh_chat" ${colHidden("tinh_chat")}>
        <div class="badge-group">
          ${t.khong_tinh_diem ? `<span class="status-badge tinh-chat-khong-tinh-diem">${escapeHtml(t.khong_tinh_diem)}</span>` : ""}
          ${t.da_chuyen_thang ? `<span class="status-badge tinh-chat-da-chuyen" title="Đã chuyển sang tháng sau, không thể chuyển tiếp">Đã chuyển</span>` : ""}
        </div>
      </td>
      <td data-col="danh_gia_phan_tram" ${colHidden("danh_gia_phan_tram")} style="position:relative">
        ${
          t.prev_cpo_danh_gia !== null
            ? `<span class="cell-prev-badge" title="${escapeHtml(`Đánh giá gần nhất (tháng trước): ${t.prev_cpo_danh_gia}%${t.prev_cpo_graded_at ? " — " + fmtGradedAt(t.prev_cpo_graded_at) : ""}${t.prev_cpo_graded_by ? " · " + t.prev_cpo_graded_by : ""}`)}">${svgIcon("i-undo")}${t.prev_cpo_danh_gia}%</span>`
            : ""
        }
        ${t.cpo_danh_gia !== null ? `<span class="tk-score is-high">${t.cpo_danh_gia}%</span>` : `<span class="tk-score is-none">Chưa chấm</span>`}
        ${renderGradingHistory(t, "percent")}
      </td>
      <td data-col="danh_gia_noi_dung" ${colHidden("danh_gia_noi_dung")}>
        ${escapeHtmlBr(t.cpo_comment)}
        ${t.cpo_graded_at ? `<div class="cell-graded-at"><svg class="icon" aria-hidden="true"><use href="icons.svg#i-clock"/></svg>${escapeHtml(fmtGradedAt(t.cpo_graded_at))}${t.cpo_graded_by ? " · " + escapeHtml(t.cpo_graded_by) : ""}</div>` : ""}
        ${renderGradingHistory(t, "content")}
      </td>
      <td><div class="actions-cell">
        <button class="small btn-edit write-action edit-btn">Sửa</button>
        <button class="small btn-delete delete-btn">Xóa</button>
        <button class="small btn-grade grade-write-action grade-btn">Chấm điểm</button>
        <button class="small btn-progress write-action progress-btn">Cập nhật tiến độ</button>
        <button class="small btn-member write-action member-btn" title="Quản lý nhân sự tham gia + chi tiết công việc của task này"><svg class="icon" aria-hidden="true"><use href="icons.svg#i-user"/></svg>Nhân sự${t.member_count ? ` (${t.member_count})` : ""}</button>
      </div></td>
    </tr>`;
    })
    .join("");

  el.taskTbody.querySelectorAll(".task-row-checkbox").forEach((checkbox) => {
    checkbox.addEventListener("change", (e) => {
      const id = Number(e.target.closest("tr").dataset.id);
      if (e.target.checked) {
        state.selectedTaskIds.add(id);
      } else {
        state.selectedTaskIds.delete(id);
      }
      updateTaskSelectionUI();
    });
  });
  el.taskTbody.querySelectorAll(".edit-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      const id = Number(e.target.closest("tr").dataset.id);
      openTaskDialog(state.tasks.find((t) => t.id === id));
    });
  });
  el.taskTbody.querySelectorAll(".grade-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      const id = Number(e.target.closest("tr").dataset.id);
      openGradeDialog(state.tasks.find((t) => t.id === id));
    });
  });
  el.taskTbody.querySelectorAll(".progress-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      const id = Number(e.target.closest("tr").dataset.id);
      openProgressDialog(state.tasks.find((t) => t.id === id));
    });
  });
  el.taskTbody.querySelectorAll(".member-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      const id = Number(e.target.closest("tr").dataset.id);
      openTaskMemberDialog(state.tasks.find((t) => t.id === id));
    });
  });
  el.taskTbody.querySelectorAll(".grade-hist-toggle").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const list = document.getElementById(btn.dataset.histTarget);
      const willOpen = list.hidden;
      // đóng các popover lịch sử khác
      el.taskTbody.querySelectorAll(".grade-history-list").forEach((l) => {
        if (l !== list) l.hidden = true;
      });
      el.taskTbody.querySelectorAll(".grade-hist-toggle").forEach((b) => b.classList.remove("open"));
      list.hidden = !willOpen;
      btn.classList.toggle("open", willOpen);
    });
  });
  el.taskTbody.querySelectorAll(".delete-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const id = Number(e.target.closest("tr").dataset.id);
      if (!await confirmDialog("Xóa task này?")) return;
      try {
        await api(`/api/tasks/${id}`, { method: "DELETE" });
        state.selectedTaskIds.delete(id);
        await loadTasks();
        showToast("Đã xóa task.", "success");
      } catch (err) {
        showToast(err.message);
      }
    });
  });

  updateTaskSelectionUI();
}

function updateTaskSelectionUI() {
  const visible = state.tasks;
  const visibleSelectedCount = visible.filter((t) => state.selectedTaskIds.has(t.id)).length;
  const count = state.selectedTaskIds.size;

  el.bulkActions.hidden = count === 0;
  el.selectedTaskCount.textContent = String(count);
  if (count === 0) closeBulkMenu();
  else updateBulkMenuItems();

  el.taskSelectAll.checked = visible.length > 0 && visibleSelectedCount === visible.length;
  el.taskSelectAll.indeterminate = visibleSelectedCount > 0 && visibleSelectedCount < visible.length;
}

function selectedTasks() {
  return state.tasksAll.filter((t) => state.selectedTaskIds.has(t.id));
}

function taskHasNatureTon(t) {
  return (t.tinh_chat ?? "")
    .split(",")
    .map((s) => s.trim())
    .includes("Nhiệm vụ tồn");
}

// Luôn liệt kê đủ các thao tác trong menu (ổn định, dễ đoán); chỉ khóa
// (disabled) kèm tooltip khi thao tác không áp dụng cho lựa chọn hiện tại.
function updateBulkMenuItems() {
  const sel = selectedTasks();
  const allNoScore = sel.length > 0 && sel.every((t) => t.khong_tinh_diem);
  const anyNoScore = sel.some((t) => t.khong_tinh_diem);
  const allTon = sel.length > 0 && sel.every(taskHasNatureTon);
  const anyTon = sel.some(taskHasNatureTon);

  const setItem = (action, { disabled = false, title = "" }) => {
    const item = el.bulkActionsMenu.querySelector(`[data-bulk-action="${action}"]`);
    if (!item) return;
    item.disabled = disabled;
    item.title = title;
  };

  // Không còn khóa cứng theo cờ da_chuyen_thang ở đây nữa — task đã chuyển
  // mà bản sao bên tháng sau đã bị xóa thì vẫn chuyển lại được bình thường
  // (server tự kiểm tra đúng việc này, xem moveTasksToNextMonth ở
  // task.service.ts). Task nào thật sự còn bản sao (chưa xóa) thì server tự
  // bỏ qua, báo lại qua "skippedAlreadyMoved" — xem toast sau khi bấm.
  setItem("ton", {
    disabled: allTon,
    title: allTon ? 'Mọi task đã chọn đều đã có "Nhiệm vụ tồn".' : "",
  });
  setItem("unmark-ton", {
    disabled: !anyTon,
    title: !anyTon ? 'Không task nào đang "Nhiệm vụ tồn".' : "",
  });
  setItem("no-score", {
    disabled: allNoScore,
    title: allNoScore ? 'Mọi task đã chọn đều đã "Không tính điểm".' : "",
  });
  setItem("unmark-no-score", {
    disabled: !anyNoScore,
    title: !anyNoScore ? 'Không task nào đang "Không tính điểm".' : "",
  });
}

function openBulkMenu() {
  updateBulkMenuItems();
  el.bulkActionsMenu.hidden = false;
  el.bulkActionsBtn.setAttribute("aria-expanded", "true");
}

function closeBulkMenu() {
  el.bulkActionsMenu.hidden = true;
  el.bulkActionsBtn.setAttribute("aria-expanded", "false");
}

el.bulkActionsBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  if (el.bulkActionsMenu.hidden) openBulkMenu();
  else closeBulkMenu();
});

document.addEventListener("click", (e) => {
  if (!el.bulkActions.hidden && !el.bulkActions.contains(e.target)) closeBulkMenu();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeBulkMenu();
});

el.bulkActionsMenu.addEventListener("click", async (e) => {
  const item = e.target.closest("[data-bulk-action]");
  if (!item || item.disabled) return;
  closeBulkMenu();
  const action = item.dataset.bulkAction;
  if (action === "move") await doMoveTasksToNextMonth();
  else if (action === "ton") await doMarkTasksTon();
  else if (action === "unmark-ton") await doUnmarkTasksTon();
  else if (action === "no-score") await doMarkTasksNoScore();
  else if (action === "unmark-no-score") await doUnmarkTasksNoScore();
  else if (action === "delete") await doDeleteTasks();
});

el.taskSelectAll.addEventListener("change", (e) => {
  if (e.target.checked) {
    state.tasks.forEach((t) => state.selectedTaskIds.add(t.id));
  } else {
    state.tasks.forEach((t) => state.selectedTaskIds.delete(t.id));
  }
  renderTasks();
});

async function doMoveTasksToNextMonth() {
  const ids = [...state.selectedTaskIds];
  if (ids.length === 0) return;
  if (
    !await confirmDialog(
      `Chuyển ${ids.length} task đã chọn sang tháng sau? Task có Deadline trước tháng đích sẽ được đánh dấu "Nhiệm vụ tồn".`,
      { danger: false },
    )
  ) {
    return;
  }
  try {
    const result = await api(`/api/periods/${state.currentPeriodId}/tasks/move-to-next-month`, {
      method: "POST",
      body: JSON.stringify({ ids }),
    });
    state.selectedTaskIds.clear();
    await loadPeriods();
    const skippedCount = result.skippedAlreadyMoved?.length ?? 0;
    const skippedNote = skippedCount > 0 ? ` (bỏ qua ${skippedCount} task đã chuyển trước đó)` : "";
    showToast(`Đã chuyển ${result.moved.length} task sang ${result.targetPeriod.label}.${skippedNote}`, "success");
  } catch (err) {
    showToast(err.message);
  }
}

async function doMarkTasksNoScore() {
  const ids = [...state.selectedTaskIds];
  if (ids.length === 0) return;
  if (!await confirmDialog(`Đánh dấu "Không tính điểm" cho ${ids.length} task đã chọn?`, { danger: false })) return;
  try {
    await api("/api/tasks/mark-no-score", {
      method: "POST",
      body: JSON.stringify({ ids }),
    });
    state.selectedTaskIds.clear();
    await loadTasks();
    showToast(`Đã đánh dấu "Không tính điểm" cho ${ids.length} task.`, "success");
  } catch (err) {
    showToast(err.message);
  }
}

async function doUnmarkTasksNoScore() {
  const ids = [...state.selectedTaskIds];
  if (ids.length === 0) return;
  if (!await confirmDialog(`Bỏ đánh dấu "Không tính điểm" cho ${ids.length} task đã chọn?`, { danger: false })) return;
  try {
    await api("/api/tasks/unmark-no-score", {
      method: "POST",
      body: JSON.stringify({ ids }),
    });
    state.selectedTaskIds.clear();
    await loadTasks();
    showToast(`Đã bỏ đánh dấu "Không tính điểm" cho ${ids.length} task.`, "success");
  } catch (err) {
    showToast(err.message);
  }
}

async function doDeleteTasks() {
  const ids = [...state.selectedTaskIds];
  if (ids.length === 0) return;
  if (!await confirmDialog(`Xóa vĩnh viễn ${ids.length} task đã chọn? Không thể hoàn tác.`)) return;
  try {
    await api("/api/tasks/delete-selected", {
      method: "POST",
      body: JSON.stringify({ ids }),
    });
    state.selectedTaskIds.clear();
    await loadTasks();
    showToast(`Đã xóa ${ids.length} task.`, "success");
  } catch (err) {
    showToast(err.message);
  }
}

async function doMarkTasksTon() {
  const ids = [...state.selectedTaskIds];
  if (ids.length === 0) return;
  if (
    !await confirmDialog(
      `Đánh dấu "Nhiệm vụ tồn" cho ${ids.length} task đã chọn? Task sẽ được gắn Tính chất "Nhiệm vụ tồn" và Không tính điểm.`,
      { danger: false },
    )
  ) {
    return;
  }
  try {
    await api("/api/tasks/mark-ton", {
      method: "POST",
      body: JSON.stringify({ ids }),
    });
    state.selectedTaskIds.clear();
    await loadTasks();
    showToast(`Đã đánh dấu "Nhiệm vụ tồn" cho ${ids.length} task.`, "success");
  } catch (err) {
    showToast(err.message);
  }
}

async function doUnmarkTasksTon() {
  const ids = [...state.selectedTaskIds];
  if (ids.length === 0) return;
  if (
    !await confirmDialog(
      `Bỏ đánh dấu "Nhiệm vụ tồn" cho ${ids.length} task đã chọn? Task sẽ bỏ Tính chất "Nhiệm vụ tồn" và bỏ Không tính điểm.`,
      { danger: false },
    )
  ) {
    return;
  }
  try {
    await api("/api/tasks/unmark-ton", {
      method: "POST",
      body: JSON.stringify({ ids }),
    });
    state.selectedTaskIds.clear();
    await loadTasks();
    showToast(`Đã bỏ đánh dấu "Nhiệm vụ tồn" cho ${ids.length} task.`, "success");
  } catch (err) {
    showToast(err.message);
  }
}

// ---- Task dialog (create / update — dùng chung cho nhập mới và cập nhật tiến độ) ----

const teamSelect = document.getElementById("f-team");

function setNatureValue(value) {
  const selected = new Set(
    (value ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
  );
  document.querySelectorAll('#f-tinh-chat-group input[type="checkbox"]').forEach((cb) => {
    cb.checked = selected.has(cb.value);
  });
}

function getNatureValue() {
  return [...document.querySelectorAll('#f-tinh-chat-group input[type="checkbox"]:checked')]
    .map((cb) => cb.value)
    .join(", ");
}

// "Nhiệm vụ tồn" là giá trị hệ thống (tự gắn khi chuyển task sang tháng
// sau), không có checkbox trong dialog Sửa — nếu task đang có sẵn, giữ lại
// nguyên khi lưu, không để form (chỉ biết các Phân loại quản lý được) xoá mất.
let editingTaskHasTon = false;

function openTaskDialog(task) {
  el.taskForm.reset();
  document.getElementById("task-id").value = task?.id ?? "";
  el.taskDialogTitle.textContent = task ? `Sửa nhiệm vụ: ${task.nhiem_vu}` : "Nhập task mới";
  editingTaskHasTon = task ? taskHasNatureTon(task) : false;

  teamSelect.innerHTML = state.teams
    .map((t) => `<option value="${t.name}">${t.name}</option>`)
    .join("");
  const chosenTeam = task?.team || state.taskFilters.team || state.currentTeam || state.teams[0]?.name || "";
  teamSelect.value = chosenTeam;

  const tagSelect = document.getElementById("f-tag");
  tagSelect.innerHTML =
    `<option value="">-- Không chọn --</option>` +
    state.tags.map((t) => `<option value="${t.ten_tag}">${t.ten_tag}</option>`).join("");
  tagSelect.value = task?.tag ?? "";

  document.getElementById("f-tinh-chat-group").innerHTML = state.categoryOptions
    .map((p) => `<label class="checkbox-option"><input type="checkbox" value="${p.ten_phan_loai}" /> ${p.ten_phan_loai}</label>`)
    .join("");
  setNatureValue(task?.tinh_chat ?? "");
  document.getElementById("f-nhiem-vu").value = task?.nhiem_vu ?? "";
  // DoD luôn là nội dung THẬT, sửa/xóa tự do bình thường — liên kết "task
  // thay thế cho task nào đã hủy" hiển thị RIÊNG ở replacementInfoEl bên
  // dưới (không còn nhét vào DoD nữa), giống kiểu khối "lịch sử" tách biệt.
  document.getElementById("f-dod").value = task?.dod ?? "";
  const replacementInfoEl = document.getElementById("f-dod-replacement-info");
  const originalTask = task?.thay_cho_task_id ? state.tasksAll.find((t) => t.id === task.thay_cho_task_id) : null;
  replacementInfoEl.hidden = !originalTask;
  if (originalTask) {
    replacementInfoEl.textContent = `Thay thế cho nhiệm vụ đã hủy: "${originalTask.nhiem_vu}".`;
  }
  document.getElementById("f-deadline").value = formatDateInput(task?.deadline);
  document.getElementById("f-dau-moi-phoi-hop").value = task?.dau_moi_phoi_hop ?? "";
  el.taskDialog.showModal();
}

el.addTaskBtn.addEventListener("click", () => {
  if (!state.currentPeriodId) {
    showToast("Hãy tạo một tháng backlog trước.");
    return;
  }
  if (state.teams.length === 0) {
    showToast("Hãy khai báo ít nhất một team trước khi nhập task.");
    return;
  }
  openTaskDialog(null);
});

el.cancelBtn.addEventListener("click", () => el.taskDialog.close());

el.taskForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("task-id").value;
  let nature = getNatureValue();
  if (editingTaskHasTon) {
    const items = nature.split(",").map((v) => v.trim()).filter(Boolean);
    if (!items.includes("Nhiệm vụ tồn")) items.push("Nhiệm vụ tồn");
    nature = items.join(", ");
  }
  const payload = {
    team: document.getElementById("f-team").value.trim(),
    tinh_chat: nature || undefined,
    tag: document.getElementById("f-tag").value || undefined,
    nhiem_vu: document.getElementById("f-nhiem-vu").value.trim(),
    dod: document.getElementById("f-dod").value.trim() || undefined,
    deadline: document.getElementById("f-deadline").value || undefined,
    dau_moi_phoi_hop: document.getElementById("f-dau-moi-phoi-hop").value.trim() || undefined,
  };

  try {
    if (id) {
      await api(`/api/tasks/${id}`, { method: "PUT", body: JSON.stringify(payload) });
      el.taskDialog.close();
      await loadTasks();
      showToast("Đã cập nhật task.", "success");
    } else {
      await api(`/api/periods/${state.currentPeriodId}/tasks`, {
        method: "POST",
        body: JSON.stringify({ ...payload, department_id: state.currentDepartmentId ?? undefined }),
      });
      el.taskDialog.close();
      await loadTasks();
      showToast("Đã thêm task mới.", "success");
    }
  } catch (err) {
    showToast(err.message);
  }
});

// ---- Chấm điểm (% Đánh giá, Nội dung đánh giá) ----

// Task đang Hủy và đã được (tự) chấm điểm — hiển thị "xin hủy ngày nào,
// ai chấm" dựa trên cpo_graded_at/cpo_graded_by sẵn có (KHÔNG lưu thêm
// field riêng) — tách biệt khỏi Nội dung đánh giá, để ô đó luôn gõ tự do
// được, không bị ghi chú hệ thống chiếm chỗ/khóa.
function cancelGradeInfoLine(task) {
  if (task?.trang_thai !== "Hủy" || !task?.cpo_graded_at) return "";
  const ngay = fmtGradedAt(task.cpo_graded_at).split(" ")[0];
  const boiNguoi = task.cpo_graded_by ? ` bởi ${task.cpo_graded_by}` : "";
  return `Nhiệm vụ đã Hủy — chấm điểm gần nhất ngày ${ngay}${boiNguoi}.`;
}

function openGradeDialog(task) {
  el.gradeForm.reset();
  document.getElementById("grade-task-id").value = task?.id ?? "";
  document.getElementById("grade-percent").value = task?.cpo_danh_gia ?? "";
  document.getElementById("grade-comment").value = task?.cpo_comment ?? "";
  const infoEl = document.getElementById("grade-comment-cancel-info");
  const infoText = cancelGradeInfoLine(task);
  infoEl.hidden = !infoText;
  infoEl.textContent = infoText;
  const fromItemsNote = document.getElementById("grade-percent-from-items-note");
  fromItemsNote.hidden = true;
  if (task?.id) {
    api(`/api/tasks/${task.id}/items`)
      .then((items) => {
        const gradedCount = (items ?? []).filter((it) => it.diem_danh_gia != null).length;
        if (gradedCount > 0) {
          fromItemsNote.hidden = false;
          fromItemsNote.textContent = `% Đánh giá đang tự tính = trung bình ${gradedCount} Việc con đã chấm (xem nút "Việc") — sửa tay ở đây vẫn lưu được, nhưng lần sau chấm lại 1 Việc con sẽ tính lại và ghi đè.`;
        }
      })
      .catch(() => {});
  }
  // Đóng khung "Trừ điểm cá nhân" mỗi lần mở lại dialog — tránh còn mở từ
  // lần chấm điểm task trước.
  document.getElementById("grade-deduction-frame").hidden = true;
  document.getElementById("grade-deduction-toggle-btn").setAttribute("aria-expanded", "false");
  loadGradeDeductions(task);
  el.gradeDialog.showModal();
}

// "Trừ điểm cá nhân" ở popup Chấm điểm — trừ 10 điểm vào "Điểm cá nhân
// (Mặc định)" của 1 nhân sự (ĐỘC LẬP với % Đánh giá task, xem
// gradeDeduction.service.ts). Tải song song: danh sách nhân sự trong tháng
// của task (cho select) + các lượt đã trừ của CHÍNH task này (ẩn khỏi
// select + hiện badge).
async function loadGradeDeductions(task) {
  const select = document.getElementById("grade-deduction-member");
  const list = document.getElementById("grade-deduction-list");
  select.innerHTML = "";
  list.innerHTML = "";
  if (!task?.id) return;
  let members = [];
  let deductions = [];
  try {
    [members, deductions] = await Promise.all([
      api(`/api/members?period_id=${task.period_id}${deptParam()}`),
      api(`/api/tasks/${task.id}/grade-deductions`),
    ]);
  } catch (err) {
    showToast(err.message);
    return;
  }
  const deductedIds = new Set(deductions.map((d) => d.member_id));
  select.innerHTML = members
    .filter((m) => !deductedIds.has(m.id))
    .map((m) => `<option value="${m.id}">${m.name}${m.team_name ? ` (${m.team_name})` : ""}</option>`)
    .join("");
  list.innerHTML = deductions
    .map(
      (d) =>
        `<span class="status-badge status-tru-diem" title="Trừ ${d.so_diem} điểm cá nhân (Mặc định)${d.tru_luc ? ` ngày ${formatDateDisplay(d.tru_luc)}` : ""}${d.nguoi_tru ? ` · ${d.nguoi_tru}` : ""}">${d.member_name}: -${d.so_diem}đ</span>`,
    )
    .join("");
}

document.getElementById("grade-deduction-toggle-btn")?.addEventListener("click", () => {
  const toggle = document.getElementById("grade-deduction-toggle-btn");
  const frame = document.getElementById("grade-deduction-frame");
  const expanded = toggle.getAttribute("aria-expanded") !== "false";
  toggle.setAttribute("aria-expanded", String(!expanded));
  frame.hidden = expanded;
});

document.getElementById("grade-deduction-submit-btn")?.addEventListener("click", async () => {
  const taskId = document.getElementById("grade-task-id").value;
  const select = document.getElementById("grade-deduction-member");
  const memberId = Number(select.value);
  if (!taskId || !Number.isFinite(memberId) || memberId <= 0) {
    showToast("Hãy chọn nhân sự.");
    return;
  }
  const memberName = select.selectedOptions[0]?.textContent ?? "";
  if (
    !(await confirmDialog(`Trừ 10 điểm cá nhân (Mặc định) của ${memberName}? Mỗi nhiệm vụ chỉ trừ được 1 lần/người.`, {
      title: "Trừ điểm cá nhân",
    }))
  )
    return;
  try {
    await api(`/api/tasks/${taskId}/grade-deductions`, {
      method: "POST",
      body: JSON.stringify({ member_id: memberId }),
    });
    showToast("Đã trừ 10 điểm cá nhân.", "success");
    const task = state.tasks.find((t) => t.id === Number(taskId));
    await loadGradeDeductions(task);
    // Làm mới sẵn state.memberKpiTheoTask — bảng Nhân sự (tab khác) sẽ thấy
    // đúng "Điểm cá nhân (Mặc định)" mới ngay khi chuyển qua, không cần đợi
    // người dùng F5 (loadMembers() tự gọi lại GET /api/kpi-theo-task).
    if (typeof loadMembers === "function") await loadMembers();
  } catch (err) {
    showToast(err.message);
  }
});

el.gradeCancelBtn.addEventListener("click", () => el.gradeDialog.close());

el.gradeForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("grade-task-id").value;
  const percentValue = document.getElementById("grade-percent").value;
  const payload = {
    cpo_danh_gia: percentValue ? Number(percentValue) : undefined,
    cpo_comment: document.getElementById("grade-comment").value.trim() || undefined,
  };

  try {
    // Route riêng /grade (khác PUT /tasks/:id sửa task thường) — chỉ admin/
    // BGĐ được phép, chặn ở requireWrite (auth.middleware.ts).
    await api(`/api/tasks/${id}/grade`, { method: "PUT", body: JSON.stringify(payload) });
    el.gradeDialog.close();
    await loadTasks();
    showToast("Đã lưu chấm điểm.", "success");
  } catch (err) {
    showToast(err.message);
  }
});

// ---- Cập nhật tiến độ (% Hoàn thành, Trạng thái, Tiến độ) ----
// Tách riêng khỏi dialog Sửa: đây là cập nhật định kỳ trong lúc làm việc,
// không đụng tới nội dung task (Team/Tag/Phân loại/Nhiệm vụ/DoD/Deadline).

let progressDialogTask = null;
// true khi đang bấm "Xin Hủy nhiệm vụ" (toggle) — KHÔNG còn là 1 lựa chọn
// trong select Trạng thái nữa (tách riêng để không bị chọn nhầm như đổi
// trạng thái thường, xem index.html).
let progressCancelRequested = false;

function openProgressDialog(task) {
  el.progressForm.reset();
  progressDialogTask = task ?? null;
  progressCancelRequested = false;
  document.getElementById("progress-task-id").value = task?.id ?? "";
  document.getElementById("progress-phan-tram").value = task?.phan_tram_hoan_thanh ?? 0;
  // Task đã ở trạng thái Hủy từ trước (do dữ liệu cũ, hoặc hủy qua đường
  // khác) -> select không còn option "Hủy" để hiển thị đúng giá trị, mặc
  // định về "Chưa thực hiện" (chỉ ảnh hưởng hiển thị, không tự đổi lại
  // trạng thái trừ khi người dùng chủ động Lưu).
  document.getElementById("progress-trang-thai").value =
    task?.trang_thai === "Hủy" ? "Chưa thực hiện" : task?.trang_thai ?? "Chưa thực hiện";
  document.getElementById("progress-tien-do").value = task?.tien_do ?? "";
  document.getElementById("progress-cancel-replacement-nhiemvu").value = "";
  updateRequestCancelBtnUI();
  updateProgressCancelWarning();
  el.progressDialog.showModal();
}

function updateRequestCancelBtnUI() {
  const btn = document.getElementById("progress-request-cancel-btn");
  // Task ĐÃ ở trạng thái Hủy từ trước (VD đã xin hủy + thay thế xong ở lần
  // mở dialog trước) -> backend chỉ xử lý ở LẦN ĐẦU chuyển vào Hủy (xem
  // updateTask, task.service.ts), bấm lại nút này không còn tác dụng gì —
  // khóa nút, không cho bấm lại, tránh hiểu nhầm là xin hủy lại được.
  if (progressDialogTask?.trang_thai === "Hủy") {
    btn.textContent = "Nhiệm vụ đã hủy";
    btn.disabled = true;
    btn.classList.remove("btn-cancel-request", "btn-exclude");
    btn.classList.add("btn-muted-disabled");
    return;
  }
  btn.disabled = false;
  btn.classList.remove("btn-muted-disabled");
  btn.textContent = progressCancelRequested ? "Bỏ xin Hủy nhiệm vụ" : "Xin Hủy nhiệm vụ";
  btn.classList.toggle("btn-exclude", progressCancelRequested);
  btn.classList.toggle("btn-cancel-request", !progressCancelRequested);
}

// % thời gian mục tiêu (đầu tháng backlog -> Deadline task) đã trôi qua —
// BẢN SAO công thức ở computeElapsedFraction (task.service.ts), chỉ để
// quyết định UI (hiện cảnh báo/bắt nhập task thay thế); server luôn tính
// lại và validate đúng, đây không phải nguồn sự thật cuối cùng.
function clientComputeElapsedFraction(task) {
  if (!task?.deadline) return null;
  const period = state.periods.find((p) => p.id === task.period_id);
  if (!period) return null;
  const start = new Date(period.year, period.month - 1, 1).getTime();
  const end = new Date(task.deadline).getTime();
  if (!Number.isFinite(end)) return null;
  const total = end - start;
  if (total <= 0) return Infinity;
  return Math.max(0, (Date.now() - start) / total);
}

function cancelPenaltyTierLabel(fraction) {
  if (fraction >= 0.75) return 5;
  if (fraction >= 2 / 3) return 10;
  return 50;
}

// Chỉ hiện cảnh báo/form task thay thế khi ĐANG xin Hủy (nút toggle) VÀ
// task chưa ở trạng thái Hủy từ trước — khớp đúng điều kiện backend (chỉ
// xử lý ở lần đầu chuyển vào Hủy, xem updateTask, task.service.ts).
function updateProgressCancelWarning() {
  const warningEl = document.getElementById("progress-cancel-warning");
  const replacementWrap = document.getElementById("progress-cancel-replacement");
  const isNewCancel = progressCancelRequested && progressDialogTask?.trang_thai !== "Hủy";
  if (!isNewCancel) {
    warningEl.hidden = true;
    replacementWrap.hidden = true;
    return;
  }
  const fraction = clientComputeElapsedFraction(progressDialogTask);
  if (fraction === null) {
    warningEl.hidden = true;
    replacementWrap.hidden = true;
    return;
  }
  if (fraction < 0.25) {
    warningEl.hidden = true;
    replacementWrap.hidden = false;
  } else {
    replacementWrap.hidden = true;
    warningEl.hidden = false;
    warningEl.textContent = `Đã trôi qua ${Math.round(Math.min(fraction, 1) * 100)}% thời gian deadline — Xin hủy lúc này sẽ tự động chấm ${cancelPenaltyTierLabel(fraction)}%.`;
  }
}

document.getElementById("progress-request-cancel-btn").addEventListener("click", () => {
  progressCancelRequested = !progressCancelRequested;
  updateRequestCancelBtnUI();
  updateProgressCancelWarning();
});

el.progressCancelBtn.addEventListener("click", () => el.progressDialog.close());

el.progressForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("progress-task-id").value;
  const payload = {
    phan_tram_hoan_thanh: Number(document.getElementById("progress-phan-tram").value) || 0,
    // Xin Hủy (nút toggle) ghi đè Trạng thái thành "Hủy" bất kể select đang
    // chọn gì — "Hủy" không còn là 1 lựa chọn trong select nữa.
    trang_thai: progressCancelRequested ? "Hủy" : document.getElementById("progress-trang-thai").value,
    tien_do: document.getElementById("progress-tien-do").value.trim() || undefined,
  };

  const replacementWrap = document.getElementById("progress-cancel-replacement");
  if (!replacementWrap.hidden) {
    const nhiemVu = document.getElementById("progress-cancel-replacement-nhiemvu").value.trim();
    if (!nhiemVu) {
      showToast("Hãy nhập Nhiệm vụ thay thế để hủy task này.");
      return;
    }
    payload.replacement_task = {
      team: progressDialogTask?.team,
      department_id: progressDialogTask?.department_id ?? undefined,
      nhiem_vu: nhiemVu,
    };
  }

  try {
    await api(`/api/tasks/${id}`, { method: "PUT", body: JSON.stringify(payload) });
    el.progressDialog.close();
    await loadTasks();
    showToast("Đã cập nhật tiến độ.", "success");
  } catch (err) {
    showToast(err.message);
  }
});

// ---- Nhân sự tham gia task (quản lý sâu hơn: ai làm task này, vai trò gì —
// VD 1 task dự án phần mềm có SM, PO, Dev, QA cùng tham gia) ----

async function openTaskMemberDialog(task) {
  if (!task) return;
  state.taskMemberTaskId = task.id;
  // % Đánh giá của task (cpo_danh_gia) — có giá trị thì mới hiện phần phân
  // bổ tỷ lệ đóng góp/điểm cá nhân, task chưa chấm điểm thì chưa có gì để
  // quy đổi.
  state.taskMemberTaskScore = task.cpo_danh_gia;
  const graded = state.taskMemberTaskScore != null;
  el.taskMemberDialogTitle.textContent = `Nhân sự tham gia: ${task.nhiem_vu}`;
  el.taskMemberDialogTeam.textContent = `Team ${task.team}`;
  el.taskMemberScoreRow.hidden = !graded;
  el.taskMemberScoreBadge.textContent = graded ? `% Đánh giá: ${state.taskMemberTaskScore}%` : "";
  state.taskMemberScoreUnit = "percent";
  el.tmScoreUnit.value = "percent";
  // Tạm bỏ lựa chọn "Thang điểm 5" ở Đơn vị điểm cá nhân cho mọi phòng ban
  // (trước đây chỉ ẩn với phòng tính KPI theo task, nay bỏ luôn với phòng
  // tính KPI theo team để tránh nhầm đơn vị).
  const scale5Option = document.getElementById("tm-score-unit-scale5");
  if (scale5Option) scale5Option.hidden = true;
  renderTaskMemberThead();
  await loadTaskMembers();
  await loadAndRenderTaskItems(task);
  el.taskMemberDialog.showModal();
}

function renderTaskMemberThead() {
  const graded = state.taskMemberTaskScore != null;
  // Tỷ lệ đóng góp KHÔNG phụ thuộc điểm task — luôn hiện được, kể cả task
  // chưa chấm điểm. Điểm cá nhân thì cần % Đánh giá của task để quy đổi nên
  // vẫn chỉ hiện khi đã chấm điểm.
  el.taskMemberThead.innerHTML = `<tr>
    <th style="width:190px">Nhân sự</th>
    <th style="width:190px">Vai trò</th>
    <th style="width:150px">Phân loại</th>
    <th style="width:120px">Tỷ lệ đóng góp (%)</th>
    ${graded ? '<th style="width:140px">Điểm theo task</th>' : ""}
    <th style="width:100px">Hours</th>
    <th style="width:90px">MD</th>
    <th style="width:570px">Nội dung công việc</th>
    <th style="width:190px">Ghi chú</th>
    <th style="width:170px"></th>
  </tr>`;
}

// Không còn bước "Thêm nhân sự tham gia" riêng — gán 1 người vào 1 Việc cụ
// thể (phần "Chi tiết công việc" bên dưới) tự động thêm luôn người đó vào
// "Nhân sự tham gia" (xem addTaskItemMember, taskItem.service.ts), nên
// bảng này chỉ còn hiển thị + sửa trực tiếp (Phân loại/Tỷ lệ đóng góp/Điểm
// cá nhân/Nội dung công việc/Ghi chú), không cần chọn/thêm người ở đây nữa.

async function loadTaskMembers() {
  if (!state.taskMemberTaskId) return;
  const [taskMembers, gradeDeductions] = await Promise.all([
    api(`/api/tasks/${state.taskMemberTaskId}/members`),
    api(`/api/tasks/${state.taskMemberTaskId}/grade-deductions`).catch(() => []),
  ]);
  state.taskMembers = taskMembers;
  // Set member_id đã bị trừ 10 điểm cá nhân (Mặc định) ở CHÍNH task này —
  // dùng để hiện badge "Đã trừ điểm" thay vì nút (xem renderTaskMembers).
  state.taskMemberGradeDeductedIds = new Set(gradeDeductions.map((d) => d.member_id));
  renderTaskMembers();
  // Danh sách Nhân sự tham gia vừa đổi -> nguồn gán vào từng Việc (phần
  // "Chi tiết công việc" gộp chung dialog này) cũng cần vẽ lại.
  if (typeof renderTaskItemList === "function" && state.taskItems) renderTaskItemList();
  // Mọi thay đổi ở popup này (tick "Việc cần xử lý gấp", Treo việc, sửa
  // Ghi chú/Nội dung công việc...) cần phản ánh ngay ở các card đôn đốc
  // Trang chủ — nếu không, phải F5 mới thấy (user phản hồi). Hàm này tự bỏ
  // qua nếu Home đang xem period khác với period đang sửa.
  syncHomeFromCurrentIfNeeded();
}

const round2 = (n) => Math.round(n * 100) / 100;
const percentToScale5 = (p) => round2(p / 20);
const scale5ToPercent = (s) => round2(s * 20);

// Escape để chèn an toàn vào NỘI DUNG (không phải thuộc tính) của
// <textarea> — khác .replace(/"/g, "&quot;") hay dùng cho value="" của
// input, ở đây cần escape cả & và < vì đứng giữa 2 thẻ.
function escapeTextareaContent(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
}

// Giãn chiều cao <textarea> vừa đủ nội dung (không cuộn trong ô, không cắt
// chữ) — xem .tm-auto-textarea ở renderTaskMembers().
function autoGrowTextarea(ta) {
  ta.style.height = "auto";
  ta.style.height = `${ta.scrollHeight}px`;
}

function renderTaskMembers() {
  const graded = state.taskMemberTaskScore != null;
  el.taskMemberEmpty.hidden = state.taskMembers.length > 0;
  el.taskMemberScoreRow.hidden = !graded;
  el.taskMemberUnitRow.hidden = !graded;
  // Tổng tỷ lệ đóng góp đã phân bổ không phụ thuộc điểm task — luôn hiện.
  el.taskMemberTotalRow.hidden = false;
  const unit = state.taskMemberScoreUnit;

  el.taskMemberTbody.innerHTML = state.taskMembers
    .map((tm) => {
      const contrib = tm.ty_le_dong_gop != null ? Number(tm.ty_le_dong_gop) : null;
      // Tỷ lệ đóng góp giữa các nhân sự cho task — không cần task đã chấm
      // điểm mới chia được, nên luôn hiện cột này.
      const contribCell = `<td><input type="number" class="inline-cell-input tm-contrib-input" data-id="${tm.id}" min="0" max="100" step="0.1" value="${contrib ?? ""}" placeholder="—" style="width:76px" /></td>`;
      let scoreCell = "";
      if (graded) {
        // Công thức tự tính (áp dụng mọi phòng ban, không phân biệt
        // theo_team/theo_task nữa — khớp đúng công thức đã dùng ở "Điểm cá
        // nhân (Tính theo task)"/tong_diem, xem taskMember.service.ts):
        // task "Hỗ trợ" nhân Tỷ lệ đóng góp; "Thực hiện chính" (hoặc chưa
        // phân loại) thì thẳng % Đánh giá, KHÔNG nhân Tỷ lệ đóng góp — tránh
        // task nhiều người chia sẻ (tỷ lệ thấp) bị kéo điểm xuống so với
        // task 1 người làm trọn (100%) dù % Đánh giá như nhau.
        const auto =
          tm.phan_loai === HO_TRO_LABEL
            ? contrib != null
              ? round2((state.taskMemberTaskScore * contrib) / 100)
              : null
            : state.taskMemberTaskScore;
        // KHÔNG còn điểm trừ "Trừ điểm cá nhân" nào áp vào điểm tự tính ở
        // đây nữa (bỏ hẳn theo yêu cầu user — xem nút "Trừ điểm cá nhân" ở
        // cột hành động bên dưới, giờ trừ thẳng vào "Điểm cá nhân (Mặc
        // định)" qua POST /api/tasks/:taskId/grade-deductions, không còn
        // đụng tới điểm hiển thị ở đây).
        const isManual = tm.diem_ca_nhan != null;
        const rawPercent = isManual ? Number(tm.diem_ca_nhan) : auto;
        const displayScore = rawPercent == null ? "" : unit === "scale5" ? percentToScale5(rawPercent) : rawPercent;
        const autoTitle =
          tm.phan_loai === HO_TRO_LABEL
            ? "Tự tính (Hỗ trợ) = % Đánh giá của task × Tỷ lệ đóng góp"
            : "Tự tính (Thực hiện chính) = thẳng % Đánh giá của task, không nhân Tỷ lệ đóng góp";
        // Dùng grid 2 cột CỐ ĐỊNH (không phải flex) — cột 1 luôn đúng 64px
        // cho ô nhập, bất kể phần đuôi (icon "↺" hay chữ "(tự tính)") dài
        // ngắn khác nhau — đảm bảo số luôn nằm cùng 1 vị trí giữa các dòng
        // (flex justify-content trước đó vẫn bị lệch do rộng phần đuôi
        // khác nhau ảnh hưởng tới layout tổng — xem ảnh chụp user gửi).
        scoreCell = `
      <td>
        <div style="display:grid;grid-template-columns:64px 1fr;align-items:center;gap:4px">
          <input type="number" class="inline-cell-input tm-score-input" data-id="${tm.id}" step="0.1" value="${displayScore}" placeholder="—" style="width:64px" />
          ${
            isManual
              ? `<span class="pill-x tm-score-reset" data-id="${tm.id}" title="Xóa điểm nhập tay, về tự tính theo %" style="justify-self:start">↺</span>`
              : `<span class="muted" style="font-size:0.68rem;white-space:nowrap;justify-self:start" title="${autoTitle}">(tự tính)</span>`
          }
        </div>
      </td>`;
      }
      const categoryOptions =
        `<option value="">— Không —</option>` +
        state.memberParticipationOptions
          .map((p) => `<option value="${p.ten_phan_loai}"${p.ten_phan_loai === tm.phan_loai ? " selected" : ""}>${p.ten_phan_loai}</option>`)
          .join("");
      return `
    <tr data-id="${tm.id}">
      <td>${tm.member_name}</td>
      <td>${tm.member_chuc_vu ?? ""}</td>
      <td>
        <select class="tm-phanloai-select inline-cell-input ${memberParticipationColorClass(tm.phan_loai)}" data-id="${tm.id}" style="border:none;font-weight:600">${categoryOptions}</select>
      </td>
      ${contribCell}
      ${scoreCell}
      <td style="text-align:center">${tm.tong_gio_cong ?? 0}h</td>
      <td style="text-align:center">${tm.tong_md ?? 0} MD</td>
      <td><textarea class="inline-cell-input tm-auto-textarea tm-work-content-input" data-id="${tm.id}" placeholder="—" rows="1">${escapeTextareaContent(tm.noi_dung_cong_viec ?? "")}</textarea></td>
      <td><textarea class="inline-cell-input tm-auto-textarea tm-note-input" data-id="${tm.id}" placeholder="—" rows="1">${escapeTextareaContent(tm.ghi_chu ?? "")}</textarea></td>
      <td>
        <div class="actions-cell" style="flex-direction:column;align-items:flex-start;gap:4px">
          <label style="display:flex;align-items:center;gap:4px;margin:0;cursor:pointer;font-size:0.78rem;white-space:nowrap">
            <input type="checkbox" class="tm-urgent-checkbox" data-id="${tm.id}" ${tm.can_xu_ly_gap ? "checked" : ""} />
            Việc cần xử lý gấp
          </label>
          ${
            tm.can_xu_ly_gap
              ? `<span class="status-badge status-huy" style="font-size:0.72rem" title="${(tm.can_xu_ly_gap_ly_do ?? "").replace(/"/g, "&quot;")}">Gấp: ${tm.can_xu_ly_gap_ly_do ?? ""} (từ ${formatDateDisplay(tm.can_xu_ly_gap_tu_ngay)})</span>`
              : tm.da_xu_ly_gap_luc
                ? `<span class="status-badge status-hoan-thanh" style="font-size:0.72rem">Đã xử lý ngày ${formatDateDisplay(tm.da_xu_ly_gap_luc)}</span>`
                : ""
          }
          ${
            // "Trừ điểm cá nhân" — trừ thẳng 10 điểm vào "Điểm cá nhân (Mặc
            // định)" của nhân sự này (POST /api/tasks/:taskId/grade-
            // deductions, CÙNG cơ chế với popup Chấm điểm — xem
            // gradeDeduction.service.ts). KHÔNG còn đụng điểm hiển thị ở cột
            // bên trái nữa. Mỗi (task, nhân sự) chỉ trừ được 1 lần — gating
            // theo state.taskMemberGradeDeductedIds (load cùng loadTaskMembers).
            // Nút × (bỏ khỏi task) xếp CÙNG DÒNG để đỡ dài cột hành động.
            `<div style="display:flex;align-items:center;gap:4px">${
              state.taskMemberGradeDeductedIds?.has(tm.member_id)
                ? `<span class="status-badge status-tru-diem" style="font-size:0.72rem" title="Đã trừ 10 điểm cá nhân (Mặc định) ở task này — mỗi task chỉ trừ được 1 lần/người">Đã trừ điểm</span>`
                : `<button type="button" class="small btn-reject tm-tru-diem-btn" data-id="${tm.id}" data-member-id="${tm.member_id}" style="white-space:nowrap" title="Trừ 10 điểm cá nhân (Mặc định) của người này (mỗi task chỉ trừ được 1 lần/người)">Trừ điểm cá nhân</button>`
            }<button type="button" class="small btn-delete tm-del-btn" data-id="${tm.id}" title="Bỏ khỏi task">×</button></div>`
          }
        </div>
      </td>
    </tr>`;
    })
    .join("");

  el.taskMemberTbody.querySelectorAll(".tm-del-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!(await confirmDialog("Bỏ nhân sự này khỏi task?", { danger: false }))) return;
      try {
        await api(`/api/task-members/${btn.dataset.id}`, { method: "DELETE" });
        await loadTaskMembers();
        await loadTasks(); // cập nhật lại số đếm ở nút "Nhân sự (N)"
      } catch (err) {
        showToast(err.message);
      }
    });
  });

  // "Trừ điểm cá nhân" — trừ thẳng 10 điểm vào "Điểm cá nhân (Mặc định)"
  // của nhân sự (grade_deductions, CÙNG endpoint với popup Chấm điểm — xem
  // loadGradeDeductions/gradeDeduction.service.ts). Backend tự Hạ KI nhân
  // sự khi tổng "Mặc định" của người đó trong tháng rơi <= 0.
  el.taskMemberTbody.querySelectorAll(".tm-tru-diem-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (
        !(await confirmDialog("Trừ 10 điểm cá nhân (Mặc định) của nhân sự này? Mỗi task chỉ được trừ 1 lần/người.", {
          title: "Trừ điểm cá nhân",
        }))
      )
        return;
      try {
        await api(`/api/tasks/${state.taskMemberTaskId}/grade-deductions`, {
          method: "POST",
          body: JSON.stringify({ member_id: Number(btn.dataset.memberId) }),
        });
        showToast("Đã trừ 10 điểm cá nhân (Mặc định).", "success");
      } catch (err) {
        showToast(err.message);
      }
      await loadTaskMembers();
      if (typeof loadMembers === "function") await loadMembers();
    });
  });

  // "Việc cần xử lý gấp" — cùng cơ chế Treo việc: tick lên bắt nhập lý do
  // (bắt buộc), tự ghi ngày; bỏ tick thì tắt thẳng, không cần lý do.
  el.taskMemberTbody.querySelectorAll(".tm-urgent-checkbox").forEach((cb) => {
    cb.addEventListener("change", async () => {
      if (cb.checked) {
        const lyDo = await promptDialog("Lý do cần đánh dấu Việc cần xử lý gấp:", { title: "Việc cần xử lý gấp" });
        if (!lyDo) {
          cb.checked = false;
          return;
        }
        try {
          await api(`/api/task-members/${cb.dataset.id}`, {
            method: "PUT",
            body: JSON.stringify({ can_xu_ly_gap: true, can_xu_ly_gap_ly_do: lyDo.trim() }),
          });
        } catch (err) {
          showToast(err.message);
        }
      } else {
        try {
          await api(`/api/task-members/${cb.dataset.id}`, {
            method: "PUT",
            body: JSON.stringify({ can_xu_ly_gap: false }),
          });
        } catch (err) {
          showToast(err.message);
        }
      }
      await loadTaskMembers();
    });
  });

  el.taskMemberTbody.querySelectorAll(".tm-phanloai-select").forEach((select) => {
    select.addEventListener("change", async () => {
      try {
        await api(`/api/task-members/${select.dataset.id}`, {
          method: "PUT",
          body: JSON.stringify({ phan_loai: select.value || null }),
        });
        await loadTaskMembers();
      } catch (err) {
        showToast(err.message);
        await loadTaskMembers();
      }
    });
  });

  // Tỷ lệ đóng góp sửa được kể cả task chưa chấm điểm.
  el.taskMemberTbody.querySelectorAll(".tm-contrib-input").forEach((input) => {
    input.addEventListener("change", async () => {
      const val = input.value.trim();
      try {
        await api(`/api/task-members/${input.dataset.id}`, {
          method: "PUT",
          body: JSON.stringify({ ty_le_dong_gop: val === "" ? null : Number(val) }),
        });
        await loadTaskMembers();
      } catch (err) {
        showToast(err.message);
        await loadTaskMembers(); // trả input về giá trị đã lưu (request bị từ chối)
      }
    });
  });

  // Nội dung công việc/Ghi chú — sửa trực tiếp trong bảng sau khi đã thêm
  // nhân sự (trước đây chỉ nhập được lúc thêm mới, không sửa lại được).
  el.taskMemberTbody.querySelectorAll(".tm-work-content-input").forEach((input) => {
    input.addEventListener("change", async () => {
      try {
        await api(`/api/task-members/${input.dataset.id}`, {
          method: "PUT",
          body: JSON.stringify({ noi_dung_cong_viec: input.value.trim() || null }),
        });
      } catch (err) {
        showToast(err.message);
        await loadTaskMembers();
      }
    });
  });
  el.taskMemberTbody.querySelectorAll(".tm-note-input").forEach((input) => {
    input.addEventListener("change", async () => {
      try {
        await api(`/api/task-members/${input.dataset.id}`, {
          method: "PUT",
          body: JSON.stringify({ ghi_chu: input.value.trim() || null }),
        });
      } catch (err) {
        showToast(err.message);
        await loadTaskMembers();
      }
    });
  });

  // Nội dung công việc/Ghi chú đổi từ <input> 1 dòng sang <textarea> tự
  // giãn chiều cao theo nội dung — trước đây text dài bị cắt, không đọc
  // được phần phía sau (user phản hồi kèm ảnh chụp). Giãn ngay lúc vẽ bảng
  // + mỗi lần gõ (input) để luôn thấy trọn nội dung đang nhập.
  el.taskMemberTbody.querySelectorAll(".tm-auto-textarea").forEach((ta) => {
    autoGrowTextarea(ta);
    ta.addEventListener("input", () => autoGrowTextarea(ta));
  });

  if (graded) {
    el.taskMemberTbody.querySelectorAll(".tm-score-input").forEach((input) => {
      input.addEventListener("change", async () => {
        const val = input.value.trim();
        const percentValue = val === "" ? null : state.taskMemberScoreUnit === "scale5" ? scale5ToPercent(Number(val)) : Number(val);
        try {
          await api(`/api/task-members/${input.dataset.id}`, {
            method: "PUT",
            body: JSON.stringify({ diem_ca_nhan: percentValue }),
          });
          await loadTaskMembers();
        } catch (err) {
          showToast(err.message);
          await loadTaskMembers();
        }
      });
    });
    el.taskMemberTbody.querySelectorAll(".tm-score-reset").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await api(`/api/task-members/${btn.dataset.id}`, {
            method: "PUT",
            body: JSON.stringify({ diem_ca_nhan: null }),
          });
          await loadTaskMembers();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  updateTaskMemberTotalBadge();
}

function updateTaskMemberTotalBadge() {
  // Tổng tỷ lệ đóng góp không phụ thuộc điểm task — tính kể cả khi task
  // chưa chấm điểm.
  const total = round2(
    state.taskMembers.reduce((s, tm) => s + (tm.ty_le_dong_gop != null ? Number(tm.ty_le_dong_gop) : 0), 0),
  );
  el.taskMemberTotalBadge.textContent = `Tổng đã phân bổ: ${total}% / 100%`;
  // Trước dùng CHUNG class trạng thái thật (status-hoan-thanh/status-huy/
  // status-default, xanh lá/đỏ/xám cũ) — đổi badge tĩnh "% Đánh giá" cạnh
  // nó sang .tm-info-badge không kéo theo đổi được badge NÀY vì set bằng
  // JS (ghi đè className mỗi lần render, html chỉnh tay không ăn — lý do
  // user vẫn thấy màu cũ dù đã sửa HTML). Đổi hẳn sang 3 class riêng của
  // khối này (tm-total-badge-*), không đụng status-hoan-thanh/status-huy
  // (vẫn dùng ở badge Trạng thái thật trong các bảng).
  el.taskMemberTotalBadge.className =
    "status-badge " +
    (Math.abs(total - 100) < 0.01 ? "tm-total-badge-ok" : total > 100 ? "tm-total-badge-over" : "tm-info-badge");
}

el.tmScoreUnit.addEventListener("change", () => {
  state.taskMemberScoreUnit = el.tmScoreUnit.value;
  renderTaskMembers();
});

// Chia đều tỷ lệ đóng góp cho tất cả nhân sự đang có trong task (làm tròn 1
// chữ số thập phân, dồn phần dư vào người cuối để tổng luôn đúng 100%). Áp
// dụng giảm trước/tăng sau để tổng không bao giờ tạm thời vượt quá 100% khi
// đang lưu tuần tự từng dòng (backend chặn cứng > 100%).
// Nhân sự "Hỗ trợ" mặc định 10% (vẫn sửa lại được sau) — phần còn lại
// (100% - tổng % của các "Hỗ trợ") mới chia đều cho các nhân sự còn lại
// (Thực hiện chính hoặc chưa phân loại). Nếu số "Hỗ trợ" quá nhiều (>10
// người, vượt 100% nếu giữ nguyên 10%/người) thì co lại đều nhau cho vừa
// 100%, tránh chặn cứng ở backend khi lưu.
const HO_TRO_LABEL = "Hỗ trợ";
const HO_TRO_DEFAULT_PERCENT = 10;

el.tmSplitEvenBtn.addEventListener("click", async () => {
  const members = state.taskMembers;
  if (members.length === 0) return;

  const supportMembers = members.filter((tm) => tm.phan_loai === HO_TRO_LABEL);
  const mainMembers = members.filter((tm) => tm.phan_loai !== HO_TRO_LABEL);

  const perSupport =
    supportMembers.length * HO_TRO_DEFAULT_PERCENT > 100
      ? round2(100 / supportMembers.length)
      : HO_TRO_DEFAULT_PERCENT;
  const supportTotal = round2(perSupport * supportMembers.length);
  const remaining = Math.max(0, round2(100 - supportTotal));

  let mainValues = [];
  if (mainMembers.length > 0) {
    const base = Math.floor((remaining / mainMembers.length) * 10) / 10;
    mainValues = new Array(mainMembers.length).fill(base);
    mainValues[mainValues.length - 1] = round2(base + round2(remaining - base * mainMembers.length));
  }

  const updates = [
    ...supportMembers.map((tm) => ({
      id: tm.id,
      newVal: perSupport,
      delta: perSupport - (tm.ty_le_dong_gop != null ? Number(tm.ty_le_dong_gop) : 0),
    })),
    ...mainMembers.map((tm, i) => ({
      id: tm.id,
      newVal: mainValues[i],
      delta: mainValues[i] - (tm.ty_le_dong_gop != null ? Number(tm.ty_le_dong_gop) : 0),
    })),
  ].sort((a, b) => a.delta - b.delta); // giảm trước, tăng sau — tránh tổng tạm thời vượt 100%

  try {
    for (const u of updates) {
      await api(`/api/task-members/${u.id}`, {
        method: "PUT",
        body: JSON.stringify({ ty_le_dong_gop: u.newVal }),
      });
    }
    await loadTaskMembers();
    showToast("Đã chia đều tỷ lệ đóng góp.", "success");
  } catch (err) {
    showToast(err.message);
    await loadTaskMembers();
  }
});

el.taskMemberCloseBtn.addEventListener("click", () => el.taskMemberDialog.close());

// ---- "Chi tiết công việc" (task_items) — tách 1 Nhiệm vụ thành từng đầu
// việc cụ thể, mỗi Việc phân công 1-nhiều nhân sự (lấy từ "Nhân sự tham
// gia" của chính task) kèm giờ công (Hours, MD tự tính = Hours/8). % Đánh
// giá của Task tự = trung bình các Việc đã chấm (xem
// recomputeTaskScoreFromItems, taskItem.service.ts) — không tính ở đây.

let taskItemDialogTask = null;

// Phần "Chi tiết công việc" GỘP vào dialog "Nhân sự tham gia" (không còn
// dialog/nút riêng) — gọi từ openTaskMemberDialog(), dùng lại CHÍNH
// state.taskMembers đã load ở đó làm nguồn nhân sự gán vào từng Việc
// (danh sách phải tham gia task trước mới gán được việc cụ thể).
function resetTaskItemAddForm() {
  document.getElementById("ti-new-ten-viec").value = "";
  document.getElementById("ti-new-trangthai").value = "Chưa thực hiện";
  document.getElementById("ti-new-gio-cong").value = "";
  document.getElementById("ti-new-md-display").textContent = "0 MD";
  document.getElementById("ti-new-noi-dung-cong-viec").value = "";
  document.getElementById("ti-new-ghi-chu").value = "";
  const memberSelect = document.getElementById("ti-new-member");
  memberSelect.innerHTML =
    `<option value="">— Không gán ngay —</option>` +
    state.members.map((m) => `<option value="${m.id}">${m.name}${m.team_name ? " (" + m.team_name + ")" : ""}</option>`).join("");
  const phanLoaiSelect = document.getElementById("ti-new-phan-loai");
  phanLoaiSelect.innerHTML =
    `<option value="">— Không —</option>` +
    state.memberParticipationOptions.map((p) => `<option value="${p.ten_phan_loai}">${p.ten_phan_loai}</option>`).join("");
}

async function loadAndRenderTaskItems(task) {
  if (!task) return;
  taskItemDialogTask = task;
  resetTaskItemAddForm();
  // Mặc định luôn ĐÓNG khung "Thêm việc" mỗi lần mở dialog — giống khung
  // "Thêm nhân sự" trước đây, đỡ chiếm chỗ khi chỉ cần xem.
  document.getElementById("ti-add-frame-toggle").setAttribute("aria-expanded", "false");
  document.getElementById("ti-add-frame-body").hidden = true;
  try {
    state.taskItems = await api(`/api/tasks/${task.id}/items`);
  } catch (err) {
    showToast(err.message);
    state.taskItems = [];
  }
  renderTaskItemList();
}

document.getElementById("ti-new-gio-cong").addEventListener("input", (e) => {
  const hours = Number(e.target.value) || 0;
  document.getElementById("ti-new-md-display").textContent = `${Math.round((hours / 8) * 100) / 100} MD`;
});

function taskItemMdLabel(it) {
  return `${it.tong_gio_cong ?? 0}h (${it.tong_md ?? 0} MD)`;
}

// Theo yêu cầu user: bỏ hẳn khung hiển thị chi tiết từng Việc (Tên việc/
// Trạng thái/% Đánh giá/Treo việc/Nhân sự phụ trách...) — chỉ còn tạo mới
// được qua khung "Thêm việc" ở trên, không hiển thị/sửa lại Việc đã tạo ở
// đây nữa. Toàn bộ logic render chi tiết (renderTaskItemCardsDetailed, đã
// không còn gọi tới) vẫn giữ nguyên bên dưới phòng khi cần bật lại.
function renderTaskItemList() {
  const wrap = document.getElementById("task-item-list");
  wrap.innerHTML = "";
}

// eslint-disable-next-line no-unused-vars
function renderTaskItemCardsDetailed() {
  const wrap = document.getElementById("task-item-list");
  if (state.taskItems.length === 0) {
    wrap.innerHTML = `<p class="muted" style="text-align:center;padding:16px">Chưa có Việc nào — nhập tên ở ô trên để thêm.</p>`;
    return;
  }
  wrap.innerHTML = state.taskItems
    .map((it) => {
      const assigneeIds = new Set(it.assignees.map((a) => a.member_id));
      // Nguồn chọn người = TOÀN BỘ nhân sự tháng đang xem (state.members,
      // giống trang Team & Nhân sự) — không còn yêu cầu phải "Thêm nhân sự
      // tham gia" trước nữa; gán vào Việc TỰ ĐỘNG thêm luôn vào "Nhân sự
      // tham gia" (xem addTaskItemMember, taskItem.service.ts).
      const availableToAdd = state.members.filter((m) => !assigneeIds.has(m.id));
      return `
    <div class="tm-add-frame" data-item-id="${it.id}" style="gap:10px">
      <div class="field-row" style="align-items:flex-end">
        <div style="flex:1">
          <label>Tên việc</label>
          <input class="inline-cell-input ti-ten-viec-input" data-id="${it.id}" value="${(it.ten_viec ?? "").replace(/"/g, "&quot;")}" style="text-align:left" />
        </div>
        <div>
          <label>Trạng thái</label>
          <select class="ti-trangthai-select" data-id="${it.id}">
            ${["Chưa thực hiện", "Đang thực hiện", "Hoàn thành", "Hủy"]
              .map((s) => `<option value="${s}" ${s === it.trang_thai ? "selected" : ""}>${s}</option>`)
              .join("")}
          </select>
        </div>
        <div style="width:110px">
          <label>% Đánh giá</label>
          <input type="number" class="inline-cell-input ti-score-input" data-id="${it.id}" min="0" max="100" value="${it.diem_danh_gia ?? ""}" placeholder="—" />
        </div>
        <button type="button" class="small btn-delete ti-delete-btn" data-id="${it.id}" title="Xóa Việc">×</button>
      </div>
      <div class="row" style="align-items:center;gap:8px">
        <span class="status-badge status-default">${taskItemMdLabel(it)}</span>
        <label style="display:flex;align-items:center;gap:6px;margin:0;cursor:pointer">
          <input type="checkbox" class="ti-treo-checkbox" data-id="${it.id}" ${it.treo_viec ? "checked" : ""} />
          Treo việc
        </label>
        ${
          it.treo_viec
            ? `<span class="status-badge status-huy" title="${(it.treo_viec_ly_do ?? "").replace(/"/g, "&quot;")}">Lý do: ${it.treo_viec_ly_do ?? ""} (từ ${formatDateDisplay(it.treo_viec_tu_ngay)})</span>`
            : ""
        }
      </div>
      <div class="row" style="flex-wrap:wrap;gap:6px">
        ${it.assignees
          .map(
            (a) =>
              `<span class="status-badge status-default" style="display:inline-flex;align-items:center;gap:6px">${a.member_name}${a.gio_cong != null ? ` — ${a.gio_cong}h` : ""}<button type="button" class="ti-assignee-remove" data-id="${a.id}" style="border:none;background:transparent;cursor:pointer;color:var(--delete);font-weight:700">×</button></span>`,
          )
          .join("")}
      </div>
      ${
        availableToAdd.length > 0
          ? `
      <div class="field-row" style="align-items:flex-end">
        <div style="flex:1">
          <label>Thêm nhân sự phụ trách</label>
          <select class="ti-assignee-select" data-id="${it.id}">
            ${availableToAdd.map((m) => `<option value="${m.id}">${m.name}${m.team_name ? " (" + m.team_name + ")" : ""}</option>`).join("")}
          </select>
        </div>
        <div style="width:110px">
          <label>Giờ công</label>
          <input type="number" class="ti-assignee-hours-input" data-id="${it.id}" min="0" step="0.5" placeholder="Hours" />
        </div>
        <div style="width:110px">
          <label>MD</label>
          <p class="muted ti-assignee-md-display" data-id="${it.id}" style="margin:0;padding:8px 0">0 MD</p>
        </div>
        <button type="button" class="small btn-exclude ti-assignee-add-btn" data-id="${it.id}">+ Gán</button>
      </div>`
          : `<p class="muted" style="margin:0;font-size:0.82rem">Đã gán hết nhân sự tháng này vào Việc đây.</p>`
      }
    </div>`;
    })
    .join("");

  wrap.querySelectorAll(".ti-ten-viec-input").forEach((input) => {
    input.addEventListener("change", async () => {
      await taskItemApiCall(`/api/task-items/${input.dataset.id}`, "PUT", { ten_viec: input.value.trim() });
    });
  });
  wrap.querySelectorAll(".ti-trangthai-select").forEach((select) => {
    select.addEventListener("change", async () => {
      await taskItemApiCall(`/api/task-items/${select.dataset.id}`, "PUT", { trang_thai: select.value });
    });
  });
  wrap.querySelectorAll(".ti-score-input").forEach((input) => {
    input.addEventListener("change", async () => {
      const val = input.value.trim();
      await taskItemApiCall(`/api/task-items/${input.dataset.id}`, "PUT", {
        diem_danh_gia: val === "" ? null : Number(val),
      });
      await loadTasks(); // % Đánh giá cấp Task có thể đã đổi theo trung bình
    });
  });
  wrap.querySelectorAll(".ti-delete-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      if (!(await confirmDialog("Xóa Việc này?"))) return;
      try {
        await api(`/api/task-items/${btn.dataset.id}`, { method: "DELETE" });
        state.taskItems = state.taskItems.filter((it) => it.id !== Number(btn.dataset.id));
        renderTaskItemList();
        await loadTasks();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
  wrap.querySelectorAll(".ti-treo-checkbox").forEach((cb) => {
    cb.addEventListener("change", async () => {
      if (cb.checked) {
        const lyDo = await promptDialog("Lý do Treo việc:", { title: "Treo việc" });
        if (!lyDo) {
          cb.checked = false;
          return;
        }
        await taskItemApiCall(`/api/task-items/${cb.dataset.id}`, "PUT", { treo_viec: true, treo_viec_ly_do: lyDo });
      } else {
        await taskItemApiCall(`/api/task-items/${cb.dataset.id}`, "PUT", { treo_viec: false });
      }
    });
  });
  wrap.querySelectorAll(".ti-assignee-hours-input").forEach((input) => {
    input.addEventListener("input", (e) => {
      const hours = Number(e.target.value) || 0;
      const display = wrap.querySelector(`.ti-assignee-md-display[data-id="${input.dataset.id}"]`);
      if (display) display.textContent = `${Math.round((hours / 8) * 100) / 100} MD`;
    });
  });
  wrap.querySelectorAll(".ti-assignee-add-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const itemId = btn.dataset.id;
      const select = wrap.querySelector(`.ti-assignee-select[data-id="${itemId}"]`);
      const hoursInput = wrap.querySelector(`.ti-assignee-hours-input[data-id="${itemId}"]`);
      if (!select || !select.value) return;
      try {
        await api(`/api/task-items/${itemId}/members`, {
          method: "POST",
          body: JSON.stringify({
            member_id: Number(select.value),
            gio_cong: hoursInput.value.trim() === "" ? undefined : Number(hoursInput.value),
          }),
        });
        // Gán người mới có thể vừa tự thêm họ vào "Nhân sự tham gia" (nếu
        // chưa có trước đó) -> nạp lại cả 2 để bảng Nhân sự tham gia cũng
        // cập nhật đúng (loadTaskMembers() tự vẽ lại task-item-list ở cuối).
        await reloadTaskItems();
        await loadTaskMembers();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
  wrap.querySelectorAll(".ti-assignee-remove").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await api(`/api/task-item-members/${btn.dataset.id}`, { method: "DELETE" });
        await reloadTaskItems();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

async function taskItemApiCall(url, method, body) {
  try {
    await api(url, { method, body: JSON.stringify(body) });
    await reloadTaskItems();
  } catch (err) {
    showToast(err.message);
    await reloadTaskItems();
  }
}

async function reloadTaskItems() {
  if (!taskItemDialogTask) return;
  try {
    state.taskItems = await api(`/api/tasks/${taskItemDialogTask.id}/items`);
  } catch (err) {
    showToast(err.message);
  }
  renderTaskItemList();
}

document.getElementById("ti-add-frame-toggle").addEventListener("click", () => {
  const toggle = document.getElementById("ti-add-frame-toggle");
  const body = document.getElementById("ti-add-frame-body");
  const expanded = toggle.getAttribute("aria-expanded") !== "false";
  toggle.setAttribute("aria-expanded", String(!expanded));
  body.hidden = expanded;
});

document.getElementById("ti-add-btn").addEventListener("click", async () => {
  const tenViec = document.getElementById("ti-new-ten-viec").value.trim();
  if (!tenViec) {
    showToast("Hãy nhập tên việc.");
    return;
  }
  const trangThai = document.getElementById("ti-new-trangthai").value;
  const memberId = document.getElementById("ti-new-member").value;
  const gioCong = document.getElementById("ti-new-gio-cong").value.trim();
  const phanLoai = document.getElementById("ti-new-phan-loai").value;
  const noiDungCongViec = document.getElementById("ti-new-noi-dung-cong-viec").value.trim();
  const ghiChu = document.getElementById("ti-new-ghi-chu").value.trim();
  try {
    const created = await api(`/api/tasks/${taskItemDialogTask.id}/items`, {
      method: "POST",
      body: JSON.stringify({ ten_viec: tenViec, trang_thai: trangThai }),
    });
    // Chọn sẵn Nhân sự ngay lúc tạo -> gán luôn (tự thêm người này vào
    // "Nhân sự tham gia" nếu chưa có, kèm Phân loại/Nội dung công việc/Ghi
    // chú — xem addTaskItemMember, taskItem.service.ts).
    if (memberId) {
      await api(`/api/task-items/${created.id}/members`, {
        method: "POST",
        body: JSON.stringify({
          member_id: Number(memberId),
          gio_cong: gioCong === "" ? undefined : Number(gioCong),
          phan_loai: phanLoai || undefined,
          noi_dung_cong_viec: noiDungCongViec || undefined,
          ghi_chu: ghiChu || undefined,
        }),
      });
    }
    resetTaskItemAddForm();
    document.getElementById("ti-add-frame-toggle").setAttribute("aria-expanded", "false");
    document.getElementById("ti-add-frame-body").hidden = true;
    await reloadTaskItems();
    if (memberId) await loadTaskMembers();
  } catch (err) {
    showToast(err.message);
  }
});

// ---- Export ----

el.exportBtn.addEventListener("click", () => {
  if (!state.currentPeriodId) {
    showToast("Hãy chọn một tháng backlog trước.");
    return;
  }
  const query = state.taskFilters.team
    ? `?team=${encodeURIComponent(state.taskFilters.team)}`
    : "";
  window.location.href = `/api/periods/${state.currentPeriodId}/tasks/export${query}`;
});

// ---- Thanh cuộn ngang phía trên bảng Nhiệm vụ ----
// Bảng Nhiệm vụ có tới 15-16 cột, thanh cuộn ngang mặc định của trình
// duyệt chỉ nằm ở CUỐI bảng (#task-table-wrap) — phải cuộn dọc hết bảng
// mới thấy được để kéo qua lại. Thêm 1 thanh giả (#task-table-scroll-top)
// PHÍA TRÊN, đồng bộ 2 chiều với thanh thật bên dưới; bề rộng thanh giả
// (spacer) khớp đúng scrollWidth thật của bảng qua ResizeObserver — tự cập
// nhật mỗi khi bảng đổi kích thước (đổi trang, ẩn/hiện cột Team theo
// cach_tinh_kpi, resize cửa sổ...), không cần sửa gì trong renderTasks().
function setupTaskScrollTopSync() {
  const top = document.getElementById("task-table-scroll-top");
  const spacer = document.getElementById("task-table-scroll-top-spacer");
  const wrap = document.getElementById("task-table-wrap");
  const table = document.getElementById("task-table");
  if (!top || !spacer || !wrap || !table) return;

  function syncWidth() {
    spacer.style.width = `${table.scrollWidth}px`;
    // Bảng không cần cuộn ngang (màn hình đủ rộng) thì ẩn hẳn thanh giả,
    // đỡ chiếm chỗ vô ích.
    top.hidden = table.scrollWidth <= wrap.clientWidth;
  }

  // Cờ chặn vòng lặp vô hạn (2 bên cùng lắng nghe "scroll" của nhau, set
  // scrollLeft của bên kia lại kích hoạt sự kiện "scroll" của chính nó).
  let syncing = false;
  top.addEventListener("scroll", () => {
    if (syncing) return;
    syncing = true;
    wrap.scrollLeft = top.scrollLeft;
    syncing = false;
  });
  wrap.addEventListener("scroll", () => {
    if (syncing) return;
    syncing = true;
    top.scrollLeft = wrap.scrollLeft;
    syncing = false;
  });

  syncWidth();
  new ResizeObserver(syncWidth).observe(table);
  window.addEventListener("resize", syncWidth);
}
setupTaskScrollTopSync();
// Tiêu đề cột "giả" nổi — bù lại sticky header sau khi bỏ max-height khỏi
// #task-table-wrap (xem comment style.css + setupFloatingTableHeader(),
// 01-state.js) để bảng luôn hiện đủ 20 dòng/trang, không co cụm cuộn
// trong khung nhỏ cố định.
setupFloatingTableHeader("task-table-wrap", "task-table");

