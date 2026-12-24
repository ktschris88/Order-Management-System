(function () {
  "use strict";

  const STORAGE_KEYS = {
    githubUrl: "oms_github_repo_url_v1",
    uploads: "oms_uploaded_files_v1",
    orders: "oms_uploaded_orders_v2",
    queue: "oms_uploaded_queue_v2",
    sidebarCollapsed: "oms_sidebar_collapsed_v1",
    colOrder: "oms_customer_col_order_v1",
    hiddenCols: "oms_customer_hidden_cols_v1"
  };

  const DEFAULT_COLUMNS = [
    { key: "soDate", label: "SO Date" },
    { key: "soNumber", label: "SO Number" },
    { key: "salesAgent", label: "Sales Agent" },
    { key: "customer", label: "Customer" },
    { key: "partNumber", label: "Part-Number" },
    { key: "quantity", label: "Quantity", numeric: true },
    { key: "pendingDuration", label: "Pending Duration" },
    { key: "locationStatus", label: "Location status" }
  ];

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }

  function loadColumnOrder() {
    const saved = loadJson(STORAGE_KEYS.colOrder, null);
    const defaultKeys = DEFAULT_COLUMNS.map((c) => c.key);
    if (!Array.isArray(saved)) return defaultKeys;
    const valid = saved.filter((k) => defaultKeys.includes(k));
    defaultKeys.forEach((k) => {
      if (!valid.includes(k)) valid.push(k);
    });
    return valid;
  }

  const state = {
    view: "dashboard",
    sidebarCollapsed: localStorage.getItem(STORAGE_KEYS.sidebarCollapsed) === "1",
    githubUrl: localStorage.getItem(STORAGE_KEYS.githubUrl) || "",
    uploads: loadJson(STORAGE_KEYS.uploads, { outstandingSO: null, assemblyProcess: null }),
    // STRICTLY loaded from uploaded files only (no seed data fallback)
    orders: loadJson(STORAGE_KEYS.orders, []),
    queue: loadJson(STORAGE_KEYS.queue, []),

    colOrder: loadColumnOrder(),
    hiddenCols: loadJson(STORAGE_KEYS.hiddenCols, []),
    // Excel-style column filters: { [colKey]: string[] | null } (null = no filter)
    colFilters: {},
    sortState: { key: null, dir: "asc" },

    // Draft inputs for top Inquire panel
    orderDraft: { customer: "", agent: "", partNumber: "" },
    orderApplied: { customer: "", agent: "", partNumber: "" },
    hasInquired: false,

    // Active column filter menu
    openFilterCol: null,
    dragColKey: null
  };

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      showToast("Storage quota reached. Try a smaller file or clear old data.");
    }
  }

  const $ = (id) => document.getElementById(id);

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / (1024 * 1024)).toFixed(2) + " MB";
  }

  function formatNumber(n) {
    return (Number(n) || 0).toLocaleString("en-US");
  }

  function formatTimestamp(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function escapeHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(msg) {
    const container = $("toastContainer");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  // Extract 4 characters after "MFS" for cross-matching OutstandingSO & AssemblyProcess
  function extractMfsCode(text) {
    const m = String(text || "").match(/MFS([A-Za-z0-9]{4})/i);
    return m ? m[1].toUpperCase() : "";
  }

  function normalizePartFilter(input) {
    const trimmed = String(input || "").trim();
    if (!trimmed) return "";
    const mfs = extractMfsCode(trimmed);
    if (mfs) return mfs;
    return trimmed.slice(0, 4).toUpperCase();
  }

  // Convert Excel serial / Date / string into DD/MM/YYYY
  function formatExcelDate(val) {
    if (val === null || val === undefined || val === "") return "";
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
      const dd = String(val.getDate()).padStart(2, "0");
      const mm = String(val.getMonth() + 1).padStart(2, "0");
      return `${dd}/${mm}/${val.getFullYear()}`;
    }
    if (typeof val === "number" && val > 20000 && val < 90000) {
      // Excel serial date (1900 system)
      const utcMs = Math.round((val - 25569) * 86400 * 1000);
      const dt = new Date(utcMs);
      const dd = String(dt.getUTCDate()).padStart(2, "0");
      const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
      return `${dd}/${mm}/${dt.getUTCFullYear()}`;
    }
    return String(val).trim();
  }

  function parseDocDate(dateStr) {
    const s = String(dateStr || "").trim();
    if (!s) return null;
    // DD/MM/YYYY
    let m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (m) {
      const dt = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    // YYYY-MM-DD
    m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (m) {
      const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    const fallback = new Date(s);
    return Number.isNaN(fallback.getTime()) ? null : fallback;
  }

  function getPendingDays(docDateStr) {
    const dt = parseDocDate(docDateStr);
    if (!dt) return null;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffMs = today.getTime() - dt.getTime();
    return Math.max(0, Math.floor(diffMs / 86400000));
  }

  function getPendingWeeks(docDateStr) {
    const days = getPendingDays(docDateStr);
    return days === null ? null : Math.floor(days / 7);
  }

  function formatPendingDuration(docDateStr) {
    const totalDays = getPendingDays(docDateStr);
    if (totalDays === null) return "—";
    const weeks = Math.floor(totalDays / 7);
    const days = totalDays % 7;
    const wLabel = weeks === 1 ? "wk" : "wks";
    const dLabel = days === 1 ? "day" : "days";
    return `${weeks} ${wLabel} ${days} ${dLabel}`;
  }

  // Offline Excel (.xls / .xlsx / .csv) parser via local vendor/xlsx.full.min.js
  function normalizeHeader(h) {
    return String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function pickCell(normRow, candidates) {
    for (const key of candidates) {
      if (normRow[key] !== undefined && normRow[key] !== "") return normRow[key];
    }
    return "";
  }

  function parseUploadedWorkbook(file, slotKey, callback) {
    if (typeof window.XLSX === "undefined") {
      showToast("Excel parser library (vendor/xlsx.full.min.js) not found.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target.result);
        const wb = window.XLSX.read(data, { type: "array", cellDates: false });
        const firstSheetName = wb.SheetNames[0];
        if (!firstSheetName) throw new Error("No sheet found in file");
        const sheet = wb.Sheets[firstSheetName];
        const rawRows = window.XLSX.utils.sheet_to_json(sheet, { defval: "" });
        if (!rawRows.length) throw new Error("No data rows found");

        const parsedRows = rawRows.map((raw) => {
          const norm = {};
          Object.keys(raw).forEach((k) => {
            norm[normalizeHeader(k)] = raw[k];
          });
          if (slotKey === "outstandingSO") {
            return {
              docNo: String(pickCell(norm, ["docno", "sonumber", "sono", "documentno"])).trim(),
              docDate: formatExcelDate(pickCell(norm, ["docdate", "sodate", "documentdate"])),
              agent: String(pickCell(norm, ["agent", "salesagent"])).trim(),
              debtor: String(pickCell(norm, ["debtorname", "customer", "debtor"])).trim(),
              item: String(pickCell(norm, ["itemdescription", "partnumber", "description", "item"])).trim(),
              qty: Number(pickCell(norm, ["qty", "quantity"])) || 0,
              remainingQty: Number(pickCell(norm, ["remainingqty", "remqty", "remaining"])) || 0,
              unitPrice: Number(pickCell(norm, ["smallestunitprice", "unitprice", "price"])) || 0
            };
          } else {
            return {
              aoNo: String(pickCell(norm, ["aono", "ao"])).trim(),
              apNo: String(pickCell(norm, ["apno", "apnumber"])).trim(),
              process: String(pickCell(norm, ["process"])).trim(),
              description: String(pickCell(norm, ["description", "itemdescription", "partnumber"])).trim(),
              status: String(pickCell(norm, ["status"])).trim(),
              aoQty: Number(pickCell(norm, ["aoqty"])) || 0,
              qty: Number(pickCell(norm, ["qty", "quantity"])) || 0,
              createdTime: formatExcelDate(pickCell(norm, ["createdtime", "createddate"])),
              apUser: String(pickCell(norm, ["apuser", "user"])).trim(),
              pendingDays: Number(pickCell(norm, ["pendingdays"])) || 0
            };
          }
        }).filter((r) => slotKey === "outstandingSO" ? (r.docNo || r.debtor || r.item) : (r.aoNo || r.apNo || r.description));

        callback(null, parsedRows);
      } catch (err) {
        callback(err, null);
      }
    };
    reader.onerror = () => callback(new Error("Failed to read file"), null);
    reader.readAsArrayBuffer(file);
  }

  const ICONS = {
    orders: `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`,
    queue: `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>`,
    salesNotes: `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="8" y1="9" x2="16" y2="9"/><line x1="8" y1="13" x2="13" y2="13"/></svg>`,
    prodNotes: `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/></svg>`,
    funnel: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>`
  };

  function applySidebarCollapsedState() {
    const sidebar = $("sidebar");
    const main = document.querySelector(".main-area");
    sidebar.classList.toggle("collapsed", state.sidebarCollapsed);
    main.classList.toggle("sidebar-collapsed", state.sidebarCollapsed);
  }

  function updateSidebarState() {
    applySidebarCollapsedState();

    document.querySelectorAll("#sidebarNav .nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === state.view);
      const label = btn.querySelector(".nav-item-label")?.textContent?.trim();
      if (label) btn.title = label;
    });

    // GitHub status
    const dot = $("githubStatusDot");
    const label = $("githubBtnLabel");
    if (state.githubUrl) {
      dot.classList.add("connected");
      dot.title = "Linked: " + state.githubUrl;
      label.textContent = "GitHub Linked";
      $("topbarGithubBtn").textContent = "GitHub ✓";
    } else {
      dot.classList.remove("connected");
      dot.title = "Not linked";
      label.textContent = "Link to GitHub";
      $("topbarGithubBtn").textContent = "GitHub";
    }

    // Upload status
    const count = (state.uploads.outstandingSO ? 1 : 0) + (state.uploads.assemblyProcess ? 1 : 0);
    const badge = $("uploadCountBadge");
    badge.textContent = count + "/2";
    badge.classList.toggle("ready", count === 2);

    const sub = $("uploadBtnSub");
    if (count === 2) sub.textContent = "Both files ready";
    else if (count === 1) sub.textContent = "1 of 2 files uploaded";
    else sub.textContent = "OutstandingSO & AssemblyProcess";
    $("openUploadBtn").title = "Upload Excel Files (" + count + "/2)";
  }

  function updateUploadModalUI() {
    const so = state.uploads.outstandingSO;
    const ap = state.uploads.assemblyProcess;

    $("slotOutstandingSO").classList.toggle("uploaded", Boolean(so));
    $("metaOutstandingSO").textContent = so
      ? `${so.name} (${formatBytes(so.size)}) • ${formatNumber(state.orders.length)} rows • ${formatTimestamp(so.uploadedAt)}`
      : "No file uploaded yet";
    $("clearOutstandingSO").style.display = so ? "inline-flex" : "none";

    $("slotAssemblyProcess").classList.toggle("uploaded", Boolean(ap));
    $("metaAssemblyProcess").textContent = ap
      ? `${ap.name} (${formatBytes(ap.size)}) • ${formatNumber(state.queue.length)} rows • ${formatTimestamp(ap.uploadedAt)}`
      : "No file uploaded yet";
    $("clearAssemblyProcess").style.display = ap ? "inline-flex" : "none";
  }

  function updateBreadcrumb() {
    const labels = {
      "dashboard": "Dashboard",
      "customer-orders": "Customer Order Report",
      "production-queue": "Production Queue & Aging Report",
      "sales-notes": "Sales Team note",
      "production-notes": "Production Team note"
    };
    const bc = $("breadcrumb");
    if (state.view === "dashboard") {
      bc.innerHTML = `<span class="breadcrumb-current">Dashboard</span>`;
    } else {
      bc.innerHTML = `
        <button class="breadcrumb-link" type="button" data-go-home="true">Dashboard</button>
        <span>/</span>
        <span class="breadcrumb-current">${escapeHtml(labels[state.view] || state.view)}</span>
      `;
      bc.querySelector("[data-go-home]")?.addEventListener("click", () => navigate("dashboard"));
    }
  }

  function closeMobileSidebar() {
    $("sidebar").classList.remove("open");
    $("sidebarOverlay").classList.remove("open");
  }

  function navigate(view) {
    state.view = view;
    closeColFilterMenu();
    closeColChooserMenu();
    closeMobileSidebar();
    updateSidebarState();
    updateBreadcrumb();
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  // Dashboard Home: Big Icon Selection in the middle of the page
  function renderDashboard(root) {
    root.innerHTML = `
      <div class="dashboard-home">
        <div class="dashboard-hero">
          <h1>Order Management System</h1>
          <p>Select a module below or use the sidebar to open each section.</p>
        </div>

        <div class="big-icon-grid">
          <button class="big-icon-card tone-blue" type="button" data-open-view="customer-orders">
            <span class="big-icon-wrap" aria-hidden="true">${ICONS.orders}</span>
            <h2 class="big-icon-title">Customer Order Report</h2>
          </button>

          <button class="big-icon-card tone-amber" type="button" data-open-view="production-queue">
            <span class="big-icon-wrap" aria-hidden="true">${ICONS.queue}</span>
            <h2 class="big-icon-title">Production Queue &amp; Aging Report</h2>
          </button>

          <button class="big-icon-card tone-emerald" type="button" data-open-view="sales-notes">
            <span class="big-icon-wrap" aria-hidden="true">${ICONS.salesNotes}</span>
            <h2 class="big-icon-title">Sales Team note</h2>
          </button>

          <button class="big-icon-card tone-violet" type="button" data-open-view="production-notes">
            <span class="big-icon-wrap" aria-hidden="true">${ICONS.prodNotes}</span>
            <h2 class="big-icon-title">Production Team note</h2>
          </button>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-open-view]").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.dataset.openView));
    });
  }

  // Build lookup Set of 4-char codes after "MFS" from uploaded AssemblyProcess file
  function getAssemblyMfsSet() {
    const set = new Set();
    state.queue.forEach((row) => {
      const code = extractMfsCode(row.description);
      if (code) set.add(code);
    });
    return set;
  }

  function getCellDisplayValue(row, colKey) {
    switch (colKey) {
      case "soDate": return row.docDate || "";
      case "soNumber": return row.docNo || "";
      case "salesAgent": return row.agent || "";
      case "customer": return row.debtor || "";
      case "partNumber": return row.item || "";
      case "quantity": return String(row.qty ?? 0);
      case "pendingDuration": return formatPendingDuration(row.docDate);
      case "locationStatus": return "Pending info";
      default: return "";
    }
  }

  function getCellSortValue(row, colKey) {
    switch (colKey) {
      case "soDate": {
        const dt = parseDocDate(row.docDate);
        return dt ? dt.getTime() : 0;
      }
      case "quantity": return Number(row.qty) || 0;
      case "pendingDuration": return getPendingDays(row.docDate) ?? -1;
      default: return getCellDisplayValue(row, colKey).toLowerCase();
    }
  }

  // Step 1: Apply top Inquire panel filters
  function getInquiredOrders() {
    const { customer, agent, partNumber } = state.orderApplied;
    const customerQ = customer.trim().toLowerCase();
    const agentQ = agent.trim().toLowerCase();
    const partCode = normalizePartFilter(partNumber);

    return state.orders.filter((row) => {
      if (customerQ && !String(row.debtor || "").toLowerCase().includes(customerQ)) return false;
      if (agentQ && String(row.agent || "").toLowerCase() !== agentQ) return false;
      if (partCode && extractMfsCode(row.item) !== partCode) return false;
      return true;
    });
  }

  // Step 2: Apply Excel-style column filters & sort
  function getDisplayedOrders() {
    let list = getInquiredOrders().filter((row) => {
      for (const colKey of Object.keys(state.colFilters)) {
        const allowed = state.colFilters[colKey];
        if (!Array.isArray(allowed)) continue;
        const val = getCellDisplayValue(row, colKey);
        if (!allowed.includes(val)) return false;
      }
      return true;
    });

    if (state.sortState.key) {
      const k = state.sortState.key;
      const dir = state.sortState.dir === "desc" ? -1 : 1;
      list = list.slice().sort((a, b) => {
        const av = getCellSortValue(a, k);
        const bv = getCellSortValue(b, k);
        if (av < bv) return -1 * dir;
        if (av > bv) return 1 * dir;
        return 0;
      });
    }
    return list;
  }

  function renderCellHtml(row, colKey, assemblyMfsSet) {
    switch (colKey) {
      case "soDate":
        return `<td>${escapeHtml(row.docDate)}</td>`;
      case "soNumber":
        return `<td><span class="doc-code">${escapeHtml(row.docNo)}</span></td>`;
      case "salesAgent":
        return `<td><span class="pill pill-slate">${escapeHtml(row.agent)}</span></td>`;
      case "customer":
        return `<td class="cell-wrap">${escapeHtml(row.debtor)}</td>`;
      case "partNumber": {
        const mfsCode = extractMfsCode(row.item);
        const matched = mfsCode && assemblyMfsSet.has(mfsCode);
        return `<td class="cell-wrap">${escapeHtml(row.item)}${matched ? `<span class="mfs-match-pill" title="Matched MFS${escapeHtml(mfsCode)} in uploaded AssemblyProcess file">AP:${escapeHtml(mfsCode)}</span>` : ""}</td>`;
      }
      case "quantity":
        return `<td class="num"><strong>${formatNumber(row.qty)}</strong></td>`;
      case "pendingDuration": {
        const days = getPendingDays(row.docDate);
        const text = formatPendingDuration(row.docDate);
        const tone = days !== null && days > 90 ? "critical" : days !== null && days > 30 ? "warn" : "";
        return `<td><span class="pending-duration-pill ${tone}">${escapeHtml(text)}</span></td>`;
      }
      case "locationStatus":
        return `<td><span class="location-pending">Pending info</span></td>`;
      default:
        return `<td></td>`;
    }
  }

  // Excel-style floating column filter menu
  function closeColFilterMenu() {
    state.openFilterCol = null;
    const menu = $("colFilterMenu");
    if (menu) menu.style.display = "none";
  }

  // Column Chooser floating menu
  function closeColChooserMenu() {
    const menu = $("colChooserMenu");
    if (menu) menu.style.display = "none";
  }

  function openColChooserMenu(anchorBtn) {
    closeColFilterMenu();
    const menu = $("colChooserMenu");
    if (menu.style.display !== "none") {
      closeColChooserMenu();
      return;
    }

    const orderedCols = state.colOrder
      .map((k) => DEFAULT_COLUMNS.find((c) => c.key === k))
      .filter(Boolean);
    const hiddenSet = new Set(Array.isArray(state.hiddenCols) ? state.hiddenCols : []);

    menu.innerHTML = `
      <div class="cfm-header">
        <span>Column Chooser</span>
        <button class="btn btn-sm btn-icon" type="button" id="ccCloseBtn" aria-label="Close column chooser">&times;</button>
      </div>
      <div class="cfm-list">
        ${orderedCols.map((col) => `
          <label class="cfm-item">
            <input type="checkbox" class="cc-col-cb" value="${col.key}" ${hiddenSet.has(col.key) ? "" : "checked"} />
            <span class="cfm-item-label">${escapeHtml(col.label)}</span>
          </label>
        `).join("")}
      </div>
      <div class="cfm-footer">
        <button class="btn btn-sm" type="button" id="ccShowAllBtn">Show All</button>
        <button class="btn btn-primary btn-sm" type="button" id="ccDoneBtn">Done</button>
      </div>
    `;

    menu.style.display = "flex";
    const rect = anchorBtn.getBoundingClientRect();
    const menuWidth = 250;
    menu.style.width = menuWidth + "px";
    let left = rect.right - menuWidth;
    if (left < 12) left = 12;
    let top = rect.bottom + 6;
    if (top + 320 > window.innerHeight) {
      top = Math.max(12, rect.top - 300);
    }
    menu.style.left = left + "px";
    menu.style.top = top + "px";

    $("ccCloseBtn").addEventListener("click", closeColChooserMenu);
    $("ccDoneBtn").addEventListener("click", closeColChooserMenu);

    $("ccShowAllBtn").addEventListener("click", () => {
      state.hiddenCols = [];
      saveJson(STORAGE_KEYS.hiddenCols, state.hiddenCols);
      menu.querySelectorAll(".cc-col-cb").forEach((cb) => { cb.checked = true; });
      renderCustomerOrders($("pageContent"));
      showToast("All columns shown");
    });

    menu.querySelectorAll(".cc-col-cb").forEach((cb) => {
      cb.addEventListener("change", () => {
        const checkedCount = Array.from(menu.querySelectorAll(".cc-col-cb")).filter((el) => el.checked).length;
        if (checkedCount === 0) {
          cb.checked = true;
          showToast("At least one column must stay visible");
          return;
        }
        state.hiddenCols = Array.from(menu.querySelectorAll(".cc-col-cb"))
          .filter((el) => !el.checked)
          .map((el) => el.value);
        saveJson(STORAGE_KEYS.hiddenCols, state.hiddenCols);
        renderCustomerOrders($("pageContent"));
      });
    });
  }

  function openColFilterMenu(colKey, anchorBtn) {
    const menu = $("colFilterMenu");
    if (state.openFilterCol === colKey && menu.style.display !== "none") {
      closeColFilterMenu();
      return;
    }
    state.openFilterCol = colKey;
    const colDef = DEFAULT_COLUMNS.find((c) => c.key === colKey);
    const baseRows = getInquiredOrders();

    // Count unique values for this column
    const counts = new Map();
    baseRows.forEach((row) => {
      const val = getCellDisplayValue(row, colKey);
      counts.set(val, (counts.get(val) || 0) + 1);
    });
    const allValues = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const activeSet = new Set(Array.isArray(state.colFilters[colKey]) ? state.colFilters[colKey] : allValues);

    menu.innerHTML = `
      <div class="cfm-header">
        <span>Filter: ${escapeHtml(colDef?.label || colKey)}</span>
        <button class="btn btn-sm btn-icon" type="button" id="cfmCloseBtn" aria-label="Close filter">&times;</button>
      </div>
      <div class="cfm-sort-row">
        <button class="cfm-sort-btn" type="button" data-cfm-sort="asc">Sort A → Z</button>
        <button class="cfm-sort-btn" type="button" data-cfm-sort="desc">Sort Z → A</button>
      </div>
      <div class="cfm-search">
        <input class="input" id="cfmSearchInput" type="text" placeholder="Search values..." />
      </div>
      <div class="cfm-list" id="cfmList">
        <label class="cfm-item" data-select-all="true">
          <input type="checkbox" id="cfmSelectAll" ${activeSet.size === allValues.length ? "checked" : ""} />
          <span class="cfm-item-label"><strong>(Select All)</strong></span>
          <span class="cfm-item-count">${baseRows.length}</span>
        </label>
        ${allValues.map((val) => `
          <label class="cfm-item" data-cfm-val-row="${escapeHtml(val.toLowerCase())}">
            <input type="checkbox" class="cfm-val-cb" value="${escapeHtml(val)}" ${activeSet.has(val) ? "checked" : ""} />
            <span class="cfm-item-label" title="${escapeHtml(val)}">${escapeHtml(val || "(Blank)")}</span>
            <span class="cfm-item-count">${counts.get(val)}</span>
          </label>
        `).join("")}
      </div>
      <div class="cfm-footer">
        <button class="btn btn-sm" type="button" id="cfmClearBtn">Clear</button>
        <button class="btn btn-primary btn-sm" type="button" id="cfmApplyBtn">Apply</button>
      </div>
    `;

    // Position neatly below anchor button and keep within viewport
    menu.style.display = "flex";
    const rect = anchorBtn.getBoundingClientRect();
    const menuWidth = 270;
    let left = rect.left;
    if (left + menuWidth > window.innerWidth - 12) left = window.innerWidth - menuWidth - 12;
    if (left < 12) left = 12;
    let top = rect.bottom + 6;
    if (top + 380 > window.innerHeight) {
      top = Math.max(12, rect.top - 360);
    }
    menu.style.left = left + "px";
    menu.style.top = top + "px";

    $("cfmCloseBtn").addEventListener("click", closeColFilterMenu);

    menu.querySelectorAll("[data-cfm-sort]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sortState = { key: colKey, dir: btn.dataset.cfmSort };
        closeColFilterMenu();
        renderCustomerOrders($("pageContent"));
      });
    });

    const selectAllCb = $("cfmSelectAll");
    const getValCbs = () => Array.from(menu.querySelectorAll(".cfm-val-cb"));
    selectAllCb.addEventListener("change", () => {
      const checked = selectAllCb.checked;
      getValCbs().forEach((cb) => {
        if (cb.closest(".cfm-item").style.display !== "none") cb.checked = checked;
      });
    });

    $("cfmSearchInput").addEventListener("input", (e) => {
      const q = e.target.value.trim().toLowerCase();
      menu.querySelectorAll("[data-cfm-val-row]").forEach((rowEl) => {
        rowEl.style.display = !q || rowEl.dataset.cfmValRow.includes(q) ? "flex" : "none";
      });
    });

    $("cfmClearBtn").addEventListener("click", () => {
      delete state.colFilters[colKey];
      closeColFilterMenu();
      renderCustomerOrders($("pageContent"));
    });

    $("cfmApplyBtn").addEventListener("click", () => {
      const checkedVals = getValCbs().filter((cb) => cb.checked).map((cb) => cb.value);
      if (checkedVals.length === allValues.length) delete state.colFilters[colKey];
      else state.colFilters[colKey] = checkedVals;
      closeColFilterMenu();
      renderCustomerOrders($("pageContent"));
    });

    setTimeout(() => $("cfmSearchInput").focus(), 30);
  }

  function renderCustomerOrders(root) {
    // If no file uploaded yet, show clean prompt (strictly no seed data fallback)
    if (!state.uploads.outstandingSO || !state.orders.length) {
      root.innerHTML = `
        <div class="view-header">
          <div>
            <h1>Customer Order Report</h1>
            <p>Upload your <strong>OutstandingSO.xls</strong> file to view data in this report.</p>
          </div>
        </div>
        <div class="empty-state">
          <h3>No OutstandingSO file uploaded yet</h3>
          <p>Click below (or use <strong>Upload Excel Files</strong> in the sidebar) to load <strong>OutstandingSO.xls</strong> and <strong>AssemblyProcess.xls</strong>.</p>
          <button class="btn btn-primary" type="button" id="emptyUploadCta" style="margin-top:12px;">Upload Excel Files</button>
        </div>
      `;
      $("emptyUploadCta").addEventListener("click", openUploadModal);
      return;
    }

    const customers = Array.from(new Set(state.orders.map((r) => r.debtor).filter(Boolean))).sort();
    const agents = Array.from(new Set(state.orders.map((r) => r.agent).filter(Boolean))).sort();
    const assemblyMfsSet = getAssemblyMfsSet();
    const rows = getDisplayedOrders();
    const hiddenSet = new Set(Array.isArray(state.hiddenCols) ? state.hiddenCols : []);
    const orderedCols = state.colOrder
      .map((k) => DEFAULT_COLUMNS.find((c) => c.key === k))
      .filter((col) => col && !hiddenSet.has(col.key));

    const activeInquireCount = [
      state.orderApplied.customer,
      state.orderApplied.agent,
      state.orderApplied.partNumber
    ].filter((v) => String(v || "").trim() !== "").length;
    const activeColFilterCount = Object.keys(state.colFilters).length;
    const hiddenCount = hiddenSet.size;

    root.innerHTML = `
      <div class="view-header">
        <div>
          <h1>Customer Order Report</h1>
          <p>Uploaded file: <strong>${escapeHtml(state.uploads.outstandingSO.name)}</strong> (${formatNumber(state.orders.length)} rows) &bull; Drag column headers to reorder</p>
        </div>
      </div>

      <form class="filter-panel" id="customerFilterForm">
        <div class="filter-grid">
          <div class="form-field">
            <label for="filterCustomer">Customer</label>
            <input class="input" id="filterCustomer" type="text" list="customerList" placeholder="All customers (Debtor Name)" value="${escapeHtml(state.orderDraft.customer)}" />
            <datalist id="customerList">
              ${customers.map((c) => `<option value="${escapeHtml(c)}"></option>`).join("")}
            </datalist>
          </div>

          <div class="form-field">
            <label for="filterAgent">Sales Agent</label>
            <select class="select" id="filterAgent">
              <option value="">All Sales Agents</option>
              ${agents.map((a) => `<option value="${escapeHtml(a)}" ${state.orderDraft.agent === a ? "selected" : ""}>${escapeHtml(a)}</option>`).join("")}
            </select>
          </div>

          <div class="form-field">
            <label for="filterPartNumber">Part-Number</label>
            <input class="input" id="filterPartNumber" type="text" placeholder="e.g. 3044 or MFS3044C" value="${escapeHtml(state.orderDraft.partNumber)}" />
          </div>
        </div>

        <div class="filter-actions">
          <span class="filter-hint">
            ${activeInquireCount > 0
              ? `${activeInquireCount} Inquire filter${activeInquireCount > 1 ? "s" : ""} applied`
              : "No filter applied — showing all uploaded OutstandingSO rows"}
          </span>
          <button class="btn" type="button" id="resetOrderFiltersBtn">Reset</button>
          <button class="btn btn-primary" type="submit" id="inquireOrdersBtn">Inquire</button>
        </div>
      </form>

      <div class="table-card">
        <div class="table-toolbar">
          <span class="table-toolbar-left">
            <strong>${formatNumber(rows.length)}</strong> row${rows.length === 1 ? "" : "s"} &bull; <strong>${orderedCols.length}</strong> of ${DEFAULT_COLUMNS.length} columns visible
          </span>
          <div class="table-toolbar-right">
            ${activeColFilterCount > 0 ? `<button class="btn btn-sm" type="button" id="clearAllColFiltersBtn">Clear Filters (${activeColFilterCount})</button>` : ""}
            <button class="btn btn-sm" type="button" id="colChooserBtn">Columns${hiddenCount > 0 ? ` (${orderedCols.length}/${DEFAULT_COLUMNS.length})` : ""}</button>
            <button class="btn btn-sm" type="button" id="resetColOrderBtn">Reset Columns</button>
          </div>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                ${orderedCols.map((col) => {
                  const isFiltered = Array.isArray(state.colFilters[col.key]);
                  const sortArrow = state.sortState.key === col.key ? (state.sortState.dir === "asc" ? " ▲" : " ▼") : "";
                  return `
                    <th class="draggable-col ${col.numeric ? "num" : ""}" draggable="true" data-col-key="${col.key}" title="Drag to reorder column">
                      <span class="th-inner">
                        <span class="th-title-wrap">
                          <span class="col-drag-grip" aria-hidden="true">⋮⋮</span>
                          <span>${escapeHtml(col.label)}${sortArrow}</span>
                        </span>
                        <button class="col-filter-btn ${isFiltered ? "active" : ""}" type="button" data-filter-col="${col.key}" title="Filter ${escapeHtml(col.label)}" aria-label="Filter ${escapeHtml(col.label)}">
                          ${ICONS.funnel}
                        </button>
                      </span>
                    </th>
                  `;
                }).join("")}
              </tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map((r) => `
                <tr>
                  ${orderedCols.map((col) => renderCellHtml(r, col.key, assemblyMfsSet)).join("")}
                </tr>
              `).join("") : `
                <tr>
                  <td colspan="${orderedCols.length}" style="text-align:center; padding:32px; color:var(--text-muted);">
                    No matching orders found.
                  </td>
                </tr>
              `}
            </tbody>
          </table>
        </div>
        <div class="table-footer">
          <span>Showing <strong>${formatNumber(rows.length)}</strong> of <strong>${formatNumber(state.orders.length)}</strong> rows</span>
          <span>Drag headers to reorder &bull; Click funnel icon for Excel-style filter</span>
        </div>
      </div>
    `;

    // Draft filter listeners (applied only when Inquire is clicked)
    $("filterCustomer").addEventListener("input", (e) => { state.orderDraft.customer = e.target.value; });
    $("filterAgent").addEventListener("change", (e) => { state.orderDraft.agent = e.target.value; });
    $("filterPartNumber").addEventListener("input", (e) => { state.orderDraft.partNumber = e.target.value; });

    $("customerFilterForm").addEventListener("submit", (e) => {
      e.preventDefault();
      state.orderApplied = { ...state.orderDraft };
      state.hasInquired = true;
      closeColFilterMenu();
      closeColChooserMenu();
      renderCustomerOrders(root);
      const count = getDisplayedOrders().length;
      showToast(`Found ${formatNumber(count)} matching order${count === 1 ? "" : "s"}`);
    });

    $("resetOrderFiltersBtn").addEventListener("click", () => {
      state.orderDraft = { customer: "", agent: "", partNumber: "" };
      state.orderApplied = { customer: "", agent: "", partNumber: "" };
      state.hasInquired = false;
      closeColFilterMenu();
      closeColChooserMenu();
      renderCustomerOrders(root);
      showToast("Filters reset");
    });

    $("clearAllColFiltersBtn")?.addEventListener("click", () => {
      state.colFilters = {};
      closeColFilterMenu();
      renderCustomerOrders(root);
      showToast("All column filters cleared");
    });

    $("colChooserBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      openColChooserMenu(e.currentTarget);
    });

    $("resetColOrderBtn").addEventListener("click", () => {
      state.colOrder = DEFAULT_COLUMNS.map((c) => c.key);
      state.hiddenCols = [];
      saveJson(STORAGE_KEYS.colOrder, state.colOrder);
      saveJson(STORAGE_KEYS.hiddenCols, state.hiddenCols);
      closeColChooserMenu();
      renderCustomerOrders(root);
      showToast("Columns reset to default");
    });

    // Excel-style column filter buttons
    root.querySelectorAll("[data-filter-col]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openColFilterMenu(btn.dataset.filterCol, btn);
      });
    });

    // Draggable table columns (HTML5 Drag & Drop)
    root.querySelectorAll("th.draggable-col").forEach((th) => {
      th.addEventListener("dragstart", (e) => {
        if (e.target.closest(".col-filter-btn")) {
          e.preventDefault();
          return;
        }
        state.dragColKey = th.dataset.colKey;
        th.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", state.dragColKey);
        closeColFilterMenu();
      });

      th.addEventListener("dragend", () => {
        state.dragColKey = null;
        root.querySelectorAll("th.draggable-col").forEach((h) => {
          h.classList.remove("dragging", "drag-over-left", "drag-over-right");
        });
      });

      th.addEventListener("dragover", (e) => {
        e.preventDefault();
        const targetKey = th.dataset.colKey;
        if (!state.dragColKey || state.dragColKey === targetKey) return;
        const rect = th.getBoundingClientRect();
        const mid = rect.left + rect.width / 2;
        th.classList.toggle("drag-over-left", e.clientX < mid);
        th.classList.toggle("drag-over-right", e.clientX >= mid);
      });

      th.addEventListener("dragleave", () => {
        th.classList.remove("drag-over-left", "drag-over-right");
      });

      th.addEventListener("drop", (e) => {
        e.preventDefault();
        const targetKey = th.dataset.colKey;
        const sourceKey = state.dragColKey || e.dataTransfer.getData("text/plain");
        if (!sourceKey || sourceKey === targetKey) return;

        const rect = th.getBoundingClientRect();
        const insertAfter = e.clientX >= rect.left + rect.width / 2;
        const newOrder = state.colOrder.filter((k) => k !== sourceKey);
        const targetIdx = newOrder.indexOf(targetKey);
        newOrder.splice(insertAfter ? targetIdx + 1 : targetIdx, 0, sourceKey);
        state.colOrder = newOrder;
        saveJson(STORAGE_KEYS.colOrder, state.colOrder);
        renderCustomerOrders(root);
      });
    });
  }

  // Empty placeholder page for the remaining 3 tabs
  function renderEmptyTab(root) {
    root.innerHTML = `<div class="blank-tab-page" aria-label="Empty page"></div>`;
  }

  function render() {
    const root = $("pageContent");
    if (state.view === "dashboard") renderDashboard(root);
    else if (state.view === "customer-orders") renderCustomerOrders(root);
    else renderEmptyTab(root);
  }

  // Upload Modal Handlers
  function openUploadModal() {
    closeMobileSidebar();
    updateUploadModalUI();
    $("uploadModalBackdrop").classList.add("open");
  }

  function closeUploadModal() {
    $("uploadModalBackdrop").classList.remove("open");
  }

  function handleFileSelected(slotKey, inputEl) {
    const file = inputEl.files?.[0];
    if (!file) return;

    parseUploadedWorkbook(file, slotKey, (err, rows) => {
      if (err) {
        showToast("Failed to read Excel file: " + err.message);
        return;
      }
      state.uploads[slotKey] = {
        name: file.name,
        size: file.size,
        rowCount: rows.length,
        uploadedAt: new Date().toISOString()
      };
      saveJson(STORAGE_KEYS.uploads, state.uploads);

      if (slotKey === "outstandingSO") {
        state.orders = rows;
        state.colFilters = {};
        saveJson(STORAGE_KEYS.orders, state.orders);
      } else {
        state.queue = rows;
        saveJson(STORAGE_KEYS.queue, state.queue);
      }

      updateSidebarState();
      updateUploadModalUI();
      if (state.view === "customer-orders") renderCustomerOrders($("pageContent"));
      showToast(`Loaded ${formatNumber(rows.length)} rows from ${file.name}`);
    });
  }

  function clearUploadedFile(slotKey, inputId) {
    state.uploads[slotKey] = null;
    $(inputId).value = "";
    saveJson(STORAGE_KEYS.uploads, state.uploads);

    if (slotKey === "outstandingSO") {
      state.orders = [];
      state.colFilters = {};
      localStorage.removeItem(STORAGE_KEYS.orders);
    } else {
      state.queue = [];
      localStorage.removeItem(STORAGE_KEYS.queue);
    }

    updateSidebarState();
    updateUploadModalUI();
    if (state.view === "customer-orders") renderCustomerOrders($("pageContent"));
    showToast("File removed");
  }

  // GitHub Modal Handlers
  function openGithubModal() {
    closeMobileSidebar();
    $("githubUrlInput").value = state.githubUrl;
    const connected = Boolean(state.githubUrl);
    $("githubConnectedActions").style.display = connected ? "flex" : "none";
    if (connected) $("openGithubExternal").href = state.githubUrl;
    const repoUrl = state.githubUrl || "https://github.com/YOUR-USERNAME/order-management-system.git";
    $("gitCommandBox").textContent =
`git remote add origin ${repoUrl.endsWith(".git") ? repoUrl : repoUrl + ".git"}
git branch -M main
git push -u origin main`;
    $("githubModalBackdrop").classList.add("open");
  }

  function closeGithubModal() {
    $("githubModalBackdrop").classList.remove("open");
  }

  function init() {
    $("brandHomeBtn").addEventListener("click", () => navigate("dashboard"));
    document.querySelectorAll("#sidebarNav .nav-item").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.dataset.view));
    });

    // Desktop Collapsible Sidebar toggle
    $("collapseSidebarBtn").addEventListener("click", () => {
      if (window.innerWidth <= 960) {
        closeMobileSidebar();
        return;
      }
      state.sidebarCollapsed = !state.sidebarCollapsed;
      localStorage.setItem(STORAGE_KEYS.sidebarCollapsed, state.sidebarCollapsed ? "1" : "0");
      updateSidebarState();
    });

    // Mobile drawer toggle
    $("mobileMenuBtn").addEventListener("click", () => {
      $("sidebar").classList.toggle("open");
      $("sidebarOverlay").classList.toggle("open");
    });
    $("sidebarOverlay").addEventListener("click", closeMobileSidebar);

    // Close popups on Escape or outside click
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeColFilterMenu();
        closeColChooserMenu();
        closeMobileSidebar();
      }
    });
    document.addEventListener("click", (e) => {
      const menu = $("colFilterMenu");
      if (menu && menu.style.display !== "none" && !menu.contains(e.target) && !e.target.closest("[data-filter-col]")) {
        closeColFilterMenu();
      }
      const chooser = $("colChooserMenu");
      if (chooser && chooser.style.display !== "none" && !chooser.contains(e.target) && !e.target.closest("#colChooserBtn")) {
        closeColChooserMenu();
      }
    });

    // Upload Excel Files modal
    $("openUploadBtn").addEventListener("click", openUploadModal);
    $("closeUploadModalBtn").addEventListener("click", closeUploadModal);
    $("doneUploadBtn").addEventListener("click", closeUploadModal);
    $("uploadModalBackdrop").addEventListener("click", (e) => {
      if (e.target === $("uploadModalBackdrop")) closeUploadModal();
    });

    $("inputOutstandingSO").addEventListener("change", (e) => handleFileSelected("outstandingSO", e.target));
    $("inputAssemblyProcess").addEventListener("change", (e) => handleFileSelected("assemblyProcess", e.target));
    $("clearOutstandingSO").addEventListener("click", () => clearUploadedFile("outstandingSO", "inputOutstandingSO"));
    $("clearAssemblyProcess").addEventListener("click", () => clearUploadedFile("assemblyProcess", "inputAssemblyProcess"));

    // GitHub modal
    $("openGithubBtn").addEventListener("click", openGithubModal);
    $("topbarGithubBtn").addEventListener("click", openGithubModal);
    $("closeGithubModalBtn").addEventListener("click", closeGithubModal);
    $("cancelGithubBtn").addEventListener("click", closeGithubModal);
    $("githubModalBackdrop").addEventListener("click", (e) => {
      if (e.target === $("githubModalBackdrop")) closeGithubModal();
    });

    $("githubForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const url = $("githubUrlInput").value.trim();
      state.githubUrl = url;
      if (url) localStorage.setItem(STORAGE_KEYS.githubUrl, url);
      else localStorage.removeItem(STORAGE_KEYS.githubUrl);
      updateSidebarState();
      closeGithubModal();
      showToast(url ? "GitHub repository link saved" : "GitHub link cleared");
    });

    $("unlinkGithubBtn").addEventListener("click", () => {
      state.githubUrl = "";
      localStorage.removeItem(STORAGE_KEYS.githubUrl);
      updateSidebarState();
      closeGithubModal();
      showToast("GitHub link removed");
    });

    $("copyGitCommandsBtn").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText($("gitCommandBox").textContent);
        showToast("Git commands copied");
      } catch {
        showToast("Select and copy the commands manually");
      }
    });

    updateSidebarState();
    updateBreadcrumb();
    render();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
