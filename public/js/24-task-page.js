// ---- Tab Nhiệm vụ: phần giao diện mới (đầu trang, thẻ lọc nhanh, đặt lại) ----
// Không đổi nghiệp vụ: chỉ nối nút mới vào các hàm/ô có sẵn (period-select,
// create-period-btn, delete-period-btn, các ô lọc, toggleTaskWarningFilter).
(function () {
  const $ = (id) => document.getElementById(id);

  // Menu "⋯" của kỳ backlog (chứa "Xóa tháng này").
  const moreBtn = $("period-more-btn");
  const moreMenu = $("period-more-menu");
  const closeMore = () => {
    moreMenu.hidden = true;
    moreBtn.setAttribute("aria-expanded", "false");
  };
  moreBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = moreMenu.hidden;
    moreMenu.hidden = !open;
    moreBtn.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", closeMore);
  document.addEventListener("keydown", (e) => e.key === "Escape" && closeMore());
  moreMenu.addEventListener("click", closeMore);

  // Popup "Tạo tháng mới".
  const dlg = $("create-period-dialog");
  $("open-create-period-btn").addEventListener("click", () => {
    const now = new Date();
    if (!$("new-year").value) $("new-year").value = now.getFullYear();
    if (!$("new-month").value) $("new-month").value = now.getMonth() + 1;
    dlg.showModal();
  });
  $("create-period-cancel").addEventListener("click", () => dlg.close());
  dlg.querySelector(".dialog-close-x").addEventListener("click", () => dlg.close());
  // Handler tạo tháng nằm ở 02-*.js (gắn vào chính nút này) — đóng popup sau khi bấm.
  $("create-period-btn").addEventListener("click", () => dlg.close());

  // Nhãn trạng thái kỳ: so tháng đang chọn với tháng hiện tại.
  function syncPeriodBadge() {
    const sel = $("period-select");
    const badge = $("period-status-badge");
    const m = /(\d{1,2})\s*\/\s*(\d{4})/.exec(sel.selectedOptions[0]?.textContent ?? "");
    if (!m) {
      badge.hidden = true;
      return;
    }
    const now = new Date();
    const diff = Number(m[2]) * 12 + Number(m[1]) - (now.getFullYear() * 12 + now.getMonth() + 1);
    const [text, cls] = diff === 0 ? ["Kỳ hiện tại", "is-current"] : diff < 0 ? ["Kỳ đã qua", "is-past"] : ["Kỳ sắp tới", "is-future"];
    $("period-status-text").textContent = text;
    badge.className = `tk-period-badge ${cls}`;
    badge.hidden = false;
  }
  $("period-select").addEventListener("change", syncPeriodBadge);
  new MutationObserver(syncPeriodBadge).observe($("period-select"), { childList: true });
  syncPeriodBadge();

  // Bỏ lọc nhanh: bấm lại đúng thẻ đang bật.
  const clearBtn = $("clear-quick-filter-btn");
  clearBtn.addEventListener("click", () => document.querySelector("#task-warnings-card .task-warning-chip.active")?.click());
  new MutationObserver(() => {
    clearBtn.hidden = !document.querySelector("#task-warnings-card .task-warning-chip.active");
  }).observe($("task-warnings-card"), { subtree: true, attributes: true, attributeFilter: ["class"] });

  // Đặt lại mọi bộ lọc (kể cả thẻ lọc nhanh).
  $("task-reset-filters").addEventListener("click", () => {
    ["filter-tinh-chat", "filter-khong-tinh-diem", "filter-team", "filter-trang-thai", "filter-tag"].forEach((id) => {
      const s = $(id);
      if (s && s.value !== "") {
        s.value = "";
        s.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    const q = $("task-search");
    if (q.value) {
      q.value = "";
      q.dispatchEvent(new Event("input", { bubbles: true }));
    }
    document.querySelector("#task-warnings-card .task-warning-chip.active")?.click();
  });

  // Thẻ có số 0 thì làm mờ (JS cũ chỉ ghi số vào .task-warning-count).
  const syncZero = () =>
    document.querySelectorAll("#task-warnings-card .tk-kpi").forEach((b) => {
      b.classList.toggle("is-zero", b.querySelector(".task-warning-count").textContent.trim() === "0");
    });
  new MutationObserver(syncZero).observe($("task-warnings-card"), { subtree: true, childList: true, characterData: true });
  syncZero();
})();

// Bấm "Xem chi tiết DOD" -> mở ngăn kéo sửa task (như thiết kế).
// User yêu cầu: bấm vào DÒNG KHÔNG mở popup sửa nhiệm vụ — chỉ khi nhấn nút
// "Sửa" (hoặc nút "Xem chi tiết DOD" này, là nút bấm tường minh).
// Nút Sửa bị ẩn theo vai trò (offsetParent null) thì không mở.
document.getElementById("task-tbody").addEventListener("click", (e) => {
  if (!e.target.closest(".tk-dod-toggle")) return;
  const tr = e.target.closest("tr[data-id]");
  if (!tr) return;
  const edit = tr.querySelector(".edit-btn");
  if (edit && edit.offsetParent !== null) edit.click();
});
