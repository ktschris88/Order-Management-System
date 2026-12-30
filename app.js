(function () {
  "use strict";

  const STORAGE_KEYS = {
    githubUrl: "oms_github_repo_url_v1",
    uploads: "oms_uploaded_files_v1",
    orders: "oms_uploaded_orders_v2",
    queue: "oms_uploaded_queue_v2",
    sidebarCollapsed: "oms_sidebar_collapsed_v1",
    colOrder: "oms_customer_col_order_v1",
    hiddenCols: "oms_customer_hidden_cols_v1",
    queueColOrder: "oms_queue_col_order_v1",
    queueHiddenCols: "oms_queue_hidden_cols_v1",
    customerLayouts: "oms_customer_layouts_v1",
    queueLayouts: "oms_queue_layouts_v1"
  };

  const DEFAULT_COLUMNS = [
    { key: "soDate", label: "SO Date" },
    { key: "soNumber", label: "SO Number" },
    { key: "salesAgent", label: "Agent" },
    { key: "customer", label: "Customer" },
    { key: "partNumber", label: "Part-Number" },
    { key: "quantity", label: "Qty", numeric: true },
    { key: "pendingDuration", label: "Pending Duration" },
    { key: "locationStatus", label: "Location status" },
    { key: "outstandingOrder", label: "Outstanding Order" }
  ];

  const DEFAULT_QUEUE_COLUMNS = [
    { key: "partNumber", label: "Part-Number" },
    { key: "aoNo", label: "AO No" },
    { key: "receivedDate", label: "Received Date" },
    { key: "process", label: "Process" },
    { key: "apQty", label: "AP Qty", numeric: true },
    { key: "processPendingDays", label: "Process Pending Days", numeric: true },
    { key: "orderPendingDays", label: "Order Pending Days", numeric: true },
    { key: "earliestOrderPendingWeeks", label: "Earliest Order Pending Weeks" },
    { key: "customerOrderStatus", label: "Customer Order Status" }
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
      if (!valid.includes(k)) {
        if (k === "outstandingOrder") {
          const locIdx = valid.indexOf("locationStatus");
          if (locIdx !== -1) valid.splice(locIdx + 1, 0, k);
          else valid.push(k);
        } else {
          valid.push(k);
        }
      }
    });
    return valid;
  }

  function loadQueueColumnOrder() {
    const saved = loadJson(STORAGE_KEYS.queueColOrder, null);
    const defaultKeys = DEFAULT_QUEUE_COLUMNS.map((c) => c.key);
    if (!Array.isArray(saved)) return defaultKeys;
    const valid = saved.filter((k) => defaultKeys.includes(k));
    defaultKeys.forEach((k) => {
      if (!valid.includes(k)) {
        if (k === "apQty") {
          const idx = valid.indexOf("process");
          if (idx !== -1) valid.splice(idx + 1, 0, k);
          else valid.push(k);
        } else if (k === "earliestOrderPendingWeeks") {
          const idx = valid.indexOf("orderPendingDays");
          if (idx !== -1) valid.splice(idx + 1, 0, k);
          else valid.push(k);
        } else if (k === "customerOrderStatus") {
          const idx = valid.indexOf("earliestOrderPendingWeeks");
          if (idx !== -1) valid.splice(idx + 1, 0, k);
          else valid.push(k);
        } else {
          valid.push(k);
        }
      }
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

    // Draft inputs for top Inquire panel (Customer Order Report)
    orderDraft: { customer: "", agent: "", partNumber: "" },
    orderApplied: { customer: "", agent: "", partNumber: "" },
    hasInquired: false,

    // Production Queue & Aging Report state (isolated from Customer Order Report)
    queueColOrder: loadQueueColumnOrder(),
    queueHiddenCols: loadJson(STORAGE_KEYS.queueHiddenCols, []),
    queueColFilters: {},
    queueSortState: { key: null, dir: "asc" },
    queueDraft: { process: "", partNumber: "", aoNo: "", agent: "" },
    queueApplied: { process: "", partNumber: "", aoNo: "", agent: "" },
    queueHasInquired: false,

    // Saved table layouts (sequence + visibility)
    customerLayouts: loadJson(STORAGE_KEYS.customerLayouts, []),
    queueLayouts: loadJson(STORAGE_KEYS.queueLayouts, []),
    activeCustomerLayoutId: "",
    activeQueueLayoutId: "",
    layoutManagerTarget: "customer",

    // Active column filter menu
    openFilterCol: null,
    dragColKey: null,
    dragOutsideTable: false,
    dragDroppedInside: false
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

  // AP Pending Days = smaller of:
  // 1) Direct "Pending Days" from AssemblyProcess
  // 2) Absolute day difference between "Doc Date" (OutstandingSO) and "Created Time" (AssemblyProcess)
  function computeApPendingDays(soRow, apRow) {
    const candidates = [];
    const rawApPending = apRow.pendingDays;
    const apPendingVal =
      rawApPending !== null && rawApPending !== undefined && rawApPending !== "" && !Number.isNaN(Number(rawApPending))
        ? Number(rawApPending)
        : null;
    if (apPendingVal !== null) candidates.push(apPendingVal);

    const soDt = parseDocDate(soRow.docDate);
    const apDt = parseDocDate(apRow.createdTime);
    const dateDiffVal =
      soDt && apDt
        ? Math.abs(Math.round((soDt.getTime() - apDt.getTime()) / 86400000))
        : null;
    if (dateDiffVal !== null) candidates.push(dateDiffVal);

    if (!candidates.length) return { value: null, apPendingVal, dateDiffVal };
    return { value: Math.min(...candidates), apPendingVal, dateDiffVal };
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

  function parseWorkbookArrayBuffer(arrayBuffer, slotKey) {
    if (typeof window.XLSX === "undefined") {
      throw new Error("Excel parser library (vendor/xlsx.full.min.js) not found.");
    }
    const data = new Uint8Array(arrayBuffer);
    const wb = window.XLSX.read(data, { type: "array", cellDates: false });
    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) throw new Error("No sheet found in file");
    const sheet = wb.Sheets[firstSheetName];
    const rawRows = window.XLSX.utils.sheet_to_json(sheet, { defval: "" });
    if (!rawRows.length) throw new Error("No data rows found");

    return rawRows.map((raw) => {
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
  }

  function parseUploadedWorkbook(file, slotKey, callback) {
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const parsedRows = parseWorkbookArrayBuffer(evt.target.result, slotKey);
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

    // GitHub status (buttons removed from sidebar and topbar)
    const dot = $("githubStatusDot");
    const label = $("githubBtnLabel");
    const topBtn = $("topbarGithubBtn");
    if (dot && label && topBtn) {
      if (state.githubUrl) {
        dot.classList.add("connected");
        dot.title = "Linked: " + state.githubUrl;
        label.textContent = "GitHub Linked";
        topBtn.textContent = "GitHub ✓";
      } else {
        dot.classList.remove("connected");
        dot.title = "Not linked";
        label.textContent = "Link to GitHub";
        topBtn.textContent = "GitHub";
      }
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
      "summary": "Summary",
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

  // Build lookup Map of 4-char codes after "MFS" -> array of matching rows from uploaded AssemblyProcess file
  function getAssemblyMfsMap() {
    const map = new Map();
    state.queue.forEach((row) => {
      const code = extractMfsCode(row.description);
      if (!code) return;
      if (!map.has(code)) map.set(code, []);
      map.get(code).push(row);
    });
    return map;
  }

  // Build lookup Map of 4-char codes after "MFS" -> array of matching rows from uploaded OutstandingSO file
  function getOutstandingMfsMap() {
    const map = new Map();
    state.orders.forEach((row) => {
      const code = extractMfsCode(row.item);
      if (!code) return;
      if (!map.has(code)) map.set(code, []);
      map.get(code).push(row);
    });
    return map;
  }

  function getCellDisplayValue(row, colKey, assemblyMap, outstandingMap) {
    switch (colKey) {
      case "soDate": return row.docDate || "";
      case "soNumber": return row.docNo || "";
      case "salesAgent": return row.agent || "";
      case "customer": return row.debtor || "";
      case "partNumber": return row.item || "";
      case "quantity": return String(row.qty ?? 0);
      case "pendingDuration": return formatPendingDuration(row.docDate);
      case "locationStatus": {
        if (!state.uploads.assemblyProcess || !state.queue.length) return "Upload AssemblyProcess.xls";
        const code = extractMfsCode(row.item);
        const map = assemblyMap || getAssemblyMfsMap();
        const matches = code ? (map.get(code) || []) : [];
        if (!matches.length) return "No AP match";
        return Array.from(new Set(matches.map((m) => m.process || "(Blank Process)"))).join(", ");
      }
      case "outstandingOrder": {
        const code = extractMfsCode(row.item);
        const map = outstandingMap || getOutstandingMfsMap();
        const matches = code ? (map.get(code) || []) : [];
        if (!matches.length) return "No Outstanding Orders";
        return Array.from(new Set(matches.map((m) => m.debtor || "(Blank Customer)"))).join(", ");
      }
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

  function renderCellHtml(row, colKey, assemblyMfsMap, outstandingMfsMap) {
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
        const matched = mfsCode && assemblyMfsMap.has(mfsCode);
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
      case "locationStatus": {
        if (!state.uploads.assemblyProcess || !state.queue.length) {
          return `<td class="location-status-cell"><span class="loc-empty">Upload AssemblyProcess.xls</span></td>`;
        }
        const mfsCode = extractMfsCode(row.item);
        const matches = mfsCode ? (assemblyMfsMap.get(mfsCode) || []) : [];
        if (!matches.length) {
          return `<td class="location-status-cell"><span class="loc-empty">No AP match</span></td>`;
        }
        return `
          <td class="location-status-cell">
            <table class="loc-subtable loc-subtable-ap" aria-label="Location status details">
              <thead>
                <tr>
                  <th>AO No</th>
                  <th>Process</th>
                  <th class="num">AP Qty</th>
                  <th class="num">AP Pending days</th>
                </tr>
              </thead>
              <tbody>
                ${matches.map((m) => {
                  const res = computeApPendingDays(row, m);
                  const label = res.value === null ? "—" : `${res.value} day${res.value === 1 ? "" : "s"}`;
                  const tipParts = [];
                  if (res.apPendingVal !== null) tipParts.push(`AP Pending Days: ${res.apPendingVal}`);
                  if (res.dateDiffVal !== null) tipParts.push(`|Doc Date - Created Time|: ${res.dateDiffVal}`);
                  const tip = tipParts.length ? ` title="${escapeHtml(tipParts.join(" | "))}"` : "";
                  return `
                  <tr>
                    <td><span class="doc-code">${escapeHtml(m.aoNo || "—")}</span></td>
                    <td>${escapeHtml(m.process || "—")}</td>
                    <td class="num">${formatNumber(m.qty)}</td>
                    <td class="num"${tip}>${escapeHtml(label)}</td>
                  </tr>`;
                }).join("")}
              </tbody>
            </table>
          </td>
        `;
      }
      case "outstandingOrder": {
        const mfsCode = extractMfsCode(row.item);
        const matches = mfsCode ? (outstandingMfsMap.get(mfsCode) || []) : [];
        if (!matches.length) {
          return `<td class="outstanding-order-cell"><span class="loc-empty">No Outstanding Orders</span></td>`;
        }
        return `
          <td class="outstanding-order-cell">
            <table class="loc-subtable loc-subtable-oo" aria-label="Outstanding Order details">
              <thead>
                <tr>
                  <th>Customer name</th>
                  <th>Order Date</th>
                  <th class="num">Order Qty</th>
                </tr>
              </thead>
              <tbody>
                ${matches.map((m) => `
                  <tr>
                    <td>${escapeHtml(m.debtor || "—")}</td>
                    <td>${escapeHtml(m.docDate || "—")}</td>
                    <td class="num">${formatNumber(m.qty)}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </td>
        `;
      }
      default:
        return `<td></td>`;
    }
  }

  function hideDragRemoveIndicator() {
    const badge = $("dragRemoveBadge");
    if (badge) badge.style.display = "none";
  }

  function hideColumnByKey(colKey) {
    const visibleKeys = state.colOrder.filter((k) => !(state.hiddenCols || []).includes(k));
    if (visibleKeys.length <= 1) {
      showToast("At least one column must stay visible");
      return;
    }
    if (!Array.isArray(state.hiddenCols)) state.hiddenCols = [];
    if (!state.hiddenCols.includes(colKey)) {
      state.hiddenCols.push(colKey);
      saveJson(STORAGE_KEYS.hiddenCols, state.hiddenCols);
      const colDef = DEFAULT_COLUMNS.find((c) => c.key === colKey);
      renderCustomerOrders($("pageContent"));
      showToast(`Hidden "${colDef?.label || colKey}" — restore from Columns`);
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
    const assemblyMfsMap = getAssemblyMfsMap();
    const outstandingMfsMap = getOutstandingMfsMap();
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
            ${renderLayoutToolbarHtml("customer")}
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
                  ${orderedCols.map((col) => renderCellHtml(r, col.key, assemblyMfsMap, outstandingMfsMap)).join("")}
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
      state.activeCustomerLayoutId = "";
      saveJson(STORAGE_KEYS.colOrder, state.colOrder);
      saveJson(STORAGE_KEYS.hiddenCols, state.hiddenCols);
      closeColChooserMenu();
      renderCustomerOrders(root);
      showToast("Columns reset to default");
    });

    bindLayoutToolbarEvents("customer");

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
        state.dragOutsideTable = false;
        state.dragDroppedInside = false;
        th.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", state.dragColKey);
        closeColFilterMenu();
        closeColChooserMenu();
      });

      th.addEventListener("dragend", () => {
        const draggedKey = state.dragColKey;
        const shouldHide = state.dragOutsideTable && !state.dragDroppedInside && draggedKey;

        state.dragColKey = null;
        state.dragOutsideTable = false;
        state.dragDroppedInside = false;

        hideDragRemoveIndicator();
        const tableCard = root.querySelector(".table-card");
        tableCard?.classList.remove("drag-outside-table");
        root.querySelectorAll("th.draggable-col").forEach((h) => {
          h.classList.remove("dragging", "drag-over-left", "drag-over-right");
        });

        if (shouldHide) {
          hideColumnByKey(draggedKey);
        }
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
        state.dragDroppedInside = true;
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
        hideDragRemoveIndicator();
        renderCustomerOrders(root);
      });
    });
  }

  // =========================================================================
  // Production Queue & Aging Report (isolated state & layout)
  // =========================================================================

  // Filter OutstandingSO rows by selected Agent (case-insensitive)
  function getOrdersForQueueAgent() {
    const agentQ = String(state.queueApplied.agent || "").trim().toLowerCase();
    if (!agentQ) return state.orders;
    return state.orders.filter((r) => String(r.agent || "").trim().toLowerCase() === agentQ);
  }

  // Build lookup Map of 4-char codes after "MFS" -> matching OutstandingSO rows (filtered by Queue Agent if set)
  function getQueueOutstandingMfsMap() {
    const map = new Map();
    getOrdersForQueueAgent().forEach((row) => {
      const code = extractMfsCode(row.item);
      if (!code) return;
      if (!map.has(code)) map.set(code, []);
      map.get(code).push(row);
    });
    return map;
  }

  // Map 4-char MFS code -> earliest valid Doc Date among matching OutstandingSO rows (filtered by Queue Agent if set)
  function getEarliestSoDateMap() {
    const map = new Map();
    getOrdersForQueueAgent().forEach((row) => {
      const code = extractMfsCode(row.item);
      if (!code) return;
      const dt = parseDocDate(row.docDate);
      if (!dt) return;
      const time = dt.getTime();
      const existing = map.get(code);
      if (!existing || time < existing.time) {
        map.set(code, { time, dateStr: row.docDate });
      }
    });
    return map;
  }

  // Final Pending Days = MIN(Outstanding SO Days, AssemblyProcess Pending Days)
  // Uses actual current system date and safely handles missing/invalid dates.
  function computeOrderPendingDays(apRow, earliestSoMap) {
    const rawApPending = apRow.pendingDays;
    const apPendingVal =
      rawApPending !== null && rawApPending !== undefined && rawApPending !== "" && Number.isFinite(Number(rawApPending))
        ? Number(rawApPending)
        : null;

    const code = extractMfsCode(apRow.description);
    const earliestInfo = code ? earliestSoMap.get(code) : null;
    const soDays = earliestInfo ? getPendingDays(earliestInfo.dateStr) : null;

    const candidates = [];
    if (soDays !== null) candidates.push(soDays);
    if (apPendingVal !== null) candidates.push(apPendingVal);

    return {
      value: candidates.length ? Math.min(...candidates) : null,
      soDays,
      earliestDateStr: earliestInfo ? earliestInfo.dateStr : null,
      apPendingVal
    };
  }

  function formatWeeksAndDays(totalDays) {
    if (totalDays === null || totalDays === undefined || !Number.isFinite(Number(totalDays))) return "—";
    const safeDays = Math.max(0, Math.floor(Number(totalDays)));
    const weeks = Math.floor(safeDays / 7);
    const days = safeDays % 7;
    const wLabel = weeks === 1 ? "week" : "weeks";
    const dLabel = days === 1 ? "day" : "days";
    return `${weeks} ${wLabel} and ${days} ${dLabel}`;
  }

  function getQueueCellDisplayValue(row, colKey, earliestSoMap, outstandingMfsMap) {
    switch (colKey) {
      case "partNumber": return row.description || "";
      case "aoNo": return row.aoNo || "";
      case "receivedDate": return row.createdTime || "";
      case "process": return row.process || "";
      case "apQty": return String(row.qty ?? 0);
      case "processPendingDays": {
        const raw = row.pendingDays;
        return raw !== null && raw !== undefined && raw !== "" && Number.isFinite(Number(raw))
          ? `${Number(raw)} day${Number(raw) === 1 ? "" : "s"}`
          : "—";
      }
      case "orderPendingDays": {
        const res = computeOrderPendingDays(row, earliestSoMap || getEarliestSoDateMap());
        return res.value === null ? "—" : `${res.value} day${res.value === 1 ? "" : "s"}`;
      }
      case "earliestOrderPendingWeeks": {
        const map = earliestSoMap || getEarliestSoDateMap();
        const code = extractMfsCode(row.description);
        const info = code ? map.get(code) : null;
        if (!info) return "—";
        const days = getPendingDays(info.dateStr);
        return formatWeeksAndDays(days);
      }
      case "customerOrderStatus": {
        const map = outstandingMfsMap || getQueueOutstandingMfsMap();
        const code = extractMfsCode(row.description);
        const matches = code ? (map.get(code) || []) : [];
        if (!matches.length) return "No Outstanding Orders";
        return Array.from(new Set(matches.map((m) => m.debtor || "(Blank Customer)"))).join(", ");
      }
      default: return "";
    }
  }

  function getQueueCellSortValue(row, colKey, earliestSoMap, outstandingMfsMap) {
    switch (colKey) {
      case "receivedDate": {
        const dt = parseDocDate(row.createdTime);
        return dt ? dt.getTime() : 0;
      }
      case "apQty":
        return Number(row.qty) || 0;
      case "processPendingDays": {
        const raw = row.pendingDays;
        return raw !== null && raw !== undefined && raw !== "" && Number.isFinite(Number(raw)) ? Number(raw) : -1;
      }
      case "orderPendingDays": {
        const res = computeOrderPendingDays(row, earliestSoMap || getEarliestSoDateMap());
        return res.value === null ? -1 : res.value;
      }
      case "earliestOrderPendingWeeks": {
        const map = earliestSoMap || getEarliestSoDateMap();
        const code = extractMfsCode(row.description);
        const info = code ? map.get(code) : null;
        if (!info) return -1;
        return getPendingDays(info.dateStr) ?? -1;
      }
      default: return getQueueCellDisplayValue(row, colKey, earliestSoMap, outstandingMfsMap).toLowerCase();
    }
  }

  function getInquiredQueue(outstandingMfsMap) {
    const { process, partNumber, aoNo, agent } = state.queueApplied;
    const processQ = process.trim().toLowerCase();
    const partCode = normalizePartFilter(partNumber);
    const aoQ = aoNo.trim().toLowerCase();
    const agentQ = String(agent || "").trim().toLowerCase();
    const ooMap = agentQ ? (outstandingMfsMap || getQueueOutstandingMfsMap()) : null;

    return state.queue.filter((row) => {
      if (processQ && String(row.process || "").toLowerCase() !== processQ) return false;
      if (partCode && extractMfsCode(row.description) !== partCode) return false;
      if (aoQ && !String(row.aoNo || "").toLowerCase().includes(aoQ)) return false;
      if (agentQ) {
        const code = extractMfsCode(row.description);
        if (!code || !ooMap.has(code)) return false;
      }
      return true;
    });
  }

  function getDisplayedQueue(earliestSoMap, outstandingMfsMap) {
    const soMap = earliestSoMap || getEarliestSoDateMap();
    const ooMap = outstandingMfsMap || getQueueOutstandingMfsMap();
    let list = getInquiredQueue(ooMap).filter((row) => {
      for (const colKey of Object.keys(state.queueColFilters)) {
        const allowed = state.queueColFilters[colKey];
        if (!Array.isArray(allowed)) continue;
        const val = getQueueCellDisplayValue(row, colKey, soMap, ooMap);
        if (!allowed.includes(val)) return false;
      }
      return true;
    });

    if (state.queueSortState.key) {
      const k = state.queueSortState.key;
      const dir = state.queueSortState.dir === "desc" ? -1 : 1;
      list = list.slice().sort((a, b) => {
        const av = getQueueCellSortValue(a, k, soMap, ooMap);
        const bv = getQueueCellSortValue(b, k, soMap, ooMap);
        if (av < bv) return -1 * dir;
        if (av > bv) return 1 * dir;
        return 0;
      });
    }
    return list;
  }

  function renderQueueCellHtml(row, colKey, earliestSoMap, outstandingMfsMap) {
    switch (colKey) {
      case "partNumber": {
        const mfsCode = extractMfsCode(row.description);
        const matched = mfsCode && earliestSoMap.has(mfsCode);
        return `<td class="cell-wrap">${escapeHtml(row.description || "—")}${matched ? `<span class="mfs-match-pill" title="Matched MFS${escapeHtml(mfsCode)} in OutstandingSO.xls">SO:${escapeHtml(mfsCode)}</span>` : ""}</td>`;
      }
      case "aoNo":
        return `<td><span class="doc-code">${escapeHtml(row.aoNo || "—")}</span></td>`;
      case "receivedDate":
        return `<td>${escapeHtml(row.createdTime || "—")}</td>`;
      case "process":
        return `<td>${escapeHtml(row.process || "—")}</td>`;
      case "apQty":
        return `<td class="num"><strong>${formatNumber(row.qty)}</strong></td>`;
      case "processPendingDays": {
        const raw = row.pendingDays;
        const valid = raw !== null && raw !== undefined && raw !== "" && Number.isFinite(Number(raw));
        if (!valid) return `<td class="num">—</td>`;
        const days = Number(raw);
        const tone = days > 90 ? "critical" : days > 30 ? "warn" : "";
        return `<td class="num"><span class="pending-duration-pill ${tone}">${days} day${days === 1 ? "" : "s"}</span></td>`;
      }
      case "orderPendingDays": {
        const res = computeOrderPendingDays(row, earliestSoMap);
        if (res.value === null) return `<td class="num">—</td>`;
        const tone = res.value > 90 ? "critical" : res.value > 30 ? "warn" : "";
        const tipParts = [];
        if (res.soDays !== null) tipParts.push(`SO Days: ${res.soDays} (Earliest: ${res.earliestDateStr})`);
        if (res.apPendingVal !== null) tipParts.push(`AP Pending Days: ${res.apPendingVal}`);
        const tip = tipParts.length ? ` title="${escapeHtml(tipParts.join(" | "))}"` : "";
        return `<td class="num"${tip}><span class="pending-duration-pill ${tone}">${res.value} day${res.value === 1 ? "" : "s"}</span></td>`;
      }
      case "earliestOrderPendingWeeks": {
        const mfsCode = extractMfsCode(row.description);
        const info = mfsCode ? earliestSoMap.get(mfsCode) : null;
        if (!info) return `<td><span class="loc-empty">—</span></td>`;
        const days = getPendingDays(info.dateStr);
        if (days === null) return `<td><span class="loc-empty">—</span></td>`;
        const tone = days > 90 ? "critical" : days > 30 ? "warn" : "";
        const text = formatWeeksAndDays(days);
        return `<td title="Earliest Doc Date: ${escapeHtml(info.dateStr)} (${days} days)"><span class="pending-duration-pill ${tone}">${escapeHtml(text)}</span></td>`;
      }
      case "customerOrderStatus": {
        const mfsCode = extractMfsCode(row.description);
        const matches = mfsCode ? (outstandingMfsMap.get(mfsCode) || []) : [];
        if (!matches.length) {
          return `<td class="outstanding-order-cell"><span class="loc-empty">No Outstanding Orders</span></td>`;
        }
        return `
          <td class="outstanding-order-cell">
            <table class="loc-subtable loc-subtable-cos" aria-label="Customer Order Status details">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th class="num">SO Qty</th>
                  <th class="num">Order Pending Days</th>
                </tr>
              </thead>
              <tbody>
                ${matches.map((m) => {
                  const days = getPendingDays(m.docDate);
                  const dayLabel = days === null ? "—" : `${days} day${days === 1 ? "" : "s"}`;
                  return `
                    <tr>
                      <td>${escapeHtml(m.debtor || "—")}</td>
                      <td class="num">${formatNumber(m.qty)}</td>
                      <td class="num" title="Doc Date: ${escapeHtml(m.docDate || "—")}">${escapeHtml(dayLabel)}</td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </td>
        `;
      }
      default:
        return `<td></td>`;
    }
  }

  function hideQueueColumnByKey(colKey) {
    const visibleKeys = state.queueColOrder.filter((k) => !(state.queueHiddenCols || []).includes(k));
    if (visibleKeys.length <= 1) {
      showToast("At least one column must stay visible");
      return;
    }
    if (!Array.isArray(state.queueHiddenCols)) state.queueHiddenCols = [];
    if (!state.queueHiddenCols.includes(colKey)) {
      state.queueHiddenCols.push(colKey);
      saveJson(STORAGE_KEYS.queueHiddenCols, state.queueHiddenCols);
      const colDef = DEFAULT_QUEUE_COLUMNS.find((c) => c.key === colKey);
      renderProductionQueue($("pageContent"));
      showToast(`Hidden "${colDef?.label || colKey}" — restore from Columns`);
    }
  }

  function openQueueColChooserMenu(anchorBtn) {
    closeColFilterMenu();
    const menu = $("colChooserMenu");
    if (menu.style.display !== "none") {
      closeColChooserMenu();
      return;
    }

    const orderedCols = state.queueColOrder
      .map((k) => DEFAULT_QUEUE_COLUMNS.find((c) => c.key === k))
      .filter(Boolean);
    const hiddenSet = new Set(Array.isArray(state.queueHiddenCols) ? state.queueHiddenCols : []);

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
      state.queueHiddenCols = [];
      saveJson(STORAGE_KEYS.queueHiddenCols, state.queueHiddenCols);
      menu.querySelectorAll(".cc-col-cb").forEach((cb) => { cb.checked = true; });
      renderProductionQueue($("pageContent"));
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
        state.queueHiddenCols = Array.from(menu.querySelectorAll(".cc-col-cb"))
          .filter((el) => !el.checked)
          .map((el) => el.value);
        saveJson(STORAGE_KEYS.queueHiddenCols, state.queueHiddenCols);
        renderProductionQueue($("pageContent"));
      });
    });
  }

  function openQueueColFilterMenu(colKey, anchorBtn) {
    const menu = $("colFilterMenu");
    if (state.openFilterCol === "q:" + colKey && menu.style.display !== "none") {
      closeColFilterMenu();
      return;
    }
    state.openFilterCol = "q:" + colKey;
    const colDef = DEFAULT_QUEUE_COLUMNS.find((c) => c.key === colKey);
    const earliestSoMap = getEarliestSoDateMap();
    const outstandingMfsMap = getQueueOutstandingMfsMap();
    const baseRows = getInquiredQueue(outstandingMfsMap);

    const counts = new Map();
    baseRows.forEach((row) => {
      const val = getQueueCellDisplayValue(row, colKey, earliestSoMap, outstandingMfsMap);
      counts.set(val, (counts.get(val) || 0) + 1);
    });
    const allValues = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const activeSet = new Set(Array.isArray(state.queueColFilters[colKey]) ? state.queueColFilters[colKey] : allValues);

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
        state.queueSortState = { key: colKey, dir: btn.dataset.cfmSort };
        closeColFilterMenu();
        renderProductionQueue($("pageContent"));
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
      delete state.queueColFilters[colKey];
      closeColFilterMenu();
      renderProductionQueue($("pageContent"));
    });

    $("cfmApplyBtn").addEventListener("click", () => {
      const checkedVals = getValCbs().filter((cb) => cb.checked).map((cb) => cb.value);
      if (checkedVals.length === allValues.length) delete state.queueColFilters[colKey];
      else state.queueColFilters[colKey] = checkedVals;
      closeColFilterMenu();
      renderProductionQueue($("pageContent"));
    });

    setTimeout(() => $("cfmSearchInput").focus(), 30);
  }

  function renderProductionQueue(root) {
    if (!state.uploads.assemblyProcess || !state.queue.length) {
      root.innerHTML = `
        <div class="view-header">
          <div>
            <h1>Production Queue &amp; Aging Report</h1>
            <p>Upload your <strong>AssemblyProcess.xls</strong> file to view data in this report.</p>
          </div>
        </div>
        <div class="empty-state">
          <h3>No AssemblyProcess file uploaded yet</h3>
          <p>Click below (or use <strong>Upload Excel Files</strong> in the sidebar) to load <strong>AssemblyProcess.xls</strong> and <strong>OutstandingSO.xls</strong>.</p>
          <button class="btn btn-primary" type="button" id="emptyQueueUploadCta" style="margin-top:12px;">Upload Excel Files</button>
        </div>
      `;
      $("emptyQueueUploadCta").addEventListener("click", openUploadModal);
      return;
    }

    const processes = Array.from(new Set(state.queue.map((r) => r.process).filter(Boolean))).sort();
    const aoList = Array.from(new Set(state.queue.map((r) => r.aoNo).filter(Boolean))).sort();
    const agents = Array.from(new Set(state.orders.map((r) => r.agent).filter(Boolean))).sort();
    const earliestSoMap = getEarliestSoDateMap();
    const outstandingMfsMap = getQueueOutstandingMfsMap();
    const rows = getDisplayedQueue(earliestSoMap, outstandingMfsMap);

    const hiddenSet = new Set(Array.isArray(state.queueHiddenCols) ? state.queueHiddenCols : []);
    const orderedCols = state.queueColOrder
      .map((k) => DEFAULT_QUEUE_COLUMNS.find((c) => c.key === k))
      .filter((col) => col && !hiddenSet.has(col.key));

    const activeInquireCount = [
      state.queueApplied.process,
      state.queueApplied.partNumber,
      state.queueApplied.aoNo,
      state.queueApplied.agent
    ].filter((v) => String(v || "").trim() !== "").length;
    const activeColFilterCount = Object.keys(state.queueColFilters).length;
    const hiddenCount = hiddenSet.size;

    root.innerHTML = `
      <div class="view-header">
        <div>
          <h1>Production Queue &amp; Aging Report</h1>
          <p>Uploaded file: <strong>${escapeHtml(state.uploads.assemblyProcess.name)}</strong> (${formatNumber(state.queue.length)} rows) &bull; Drag column headers to reorder</p>
        </div>
      </div>

      <form class="filter-panel" id="queueFilterForm">
        <div class="filter-grid filter-grid-4">
          <div class="form-field">
            <label for="filterQueueProcess">Process</label>
            <select class="select" id="filterQueueProcess">
              <option value="">All Processes</option>
              ${processes.map((p) => `<option value="${escapeHtml(p)}" ${state.queueDraft.process === p ? "selected" : ""}>${escapeHtml(p)}</option>`).join("")}
            </select>
          </div>

          <div class="form-field">
            <label for="filterQueuePartNumber">Part-Number</label>
            <input class="input" id="filterQueuePartNumber" type="text" placeholder="e.g. 3044 or MFS3044C" value="${escapeHtml(state.queueDraft.partNumber)}" />
          </div>

          <div class="form-field">
            <label for="filterQueueAoNo">AO No</label>
            <input class="input" id="filterQueueAoNo" type="text" list="aoNoList" placeholder="All AO numbers" value="${escapeHtml(state.queueDraft.aoNo)}" />
            <datalist id="aoNoList">
              ${aoList.map((a) => `<option value="${escapeHtml(a)}"></option>`).join("")}
            </datalist>
          </div>

          <div class="form-field">
            <label for="filterQueueAgent">Agent</label>
            <select class="select" id="filterQueueAgent">
              <option value="">All Agents</option>
              ${agents.map((a) => `<option value="${escapeHtml(a)}" ${state.queueDraft.agent === a ? "selected" : ""}>${escapeHtml(a)}</option>`).join("")}
            </select>
          </div>
        </div>

        <div class="filter-actions">
          <span class="filter-hint">
            ${activeInquireCount > 0
              ? `${activeInquireCount} Inquire filter${activeInquireCount > 1 ? "s" : ""} applied`
              : "No filter applied — showing all uploaded AssemblyProcess rows"}
          </span>
          <button class="btn" type="button" id="resetQueueFiltersBtn">Reset</button>
          <button class="btn btn-primary" type="submit" id="inquireQueueBtn">Inquire</button>
        </div>
      </form>

      <div class="table-card">
        <div class="table-toolbar">
          <span class="table-toolbar-left">
            <strong>${formatNumber(rows.length)}</strong> row${rows.length === 1 ? "" : "s"} &bull; <strong>${orderedCols.length}</strong> of ${DEFAULT_QUEUE_COLUMNS.length} columns visible
          </span>
          <div class="table-toolbar-right">
            ${activeColFilterCount > 0 ? `<button class="btn btn-sm" type="button" id="clearAllQueueColFiltersBtn">Clear Filters (${activeColFilterCount})</button>` : ""}
            ${renderLayoutToolbarHtml("queue")}
            <button class="btn btn-sm" type="button" id="colChooserBtn">Columns${hiddenCount > 0 ? ` (${orderedCols.length}/${DEFAULT_QUEUE_COLUMNS.length})` : ""}</button>
            <button class="btn btn-sm" type="button" id="resetQueueColOrderBtn">Reset Columns</button>
          </div>
        </div>
        <div class="table-scroll">
          <table class="data-table data-table-queue">
            <thead>
              <tr>
                ${orderedCols.map((col) => {
                  const isFiltered = Array.isArray(state.queueColFilters[col.key]);
                  const sortArrow = state.queueSortState.key === col.key ? (state.queueSortState.dir === "asc" ? " ▲" : " ▼") : "";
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
                  ${orderedCols.map((col) => renderQueueCellHtml(r, col.key, earliestSoMap, outstandingMfsMap)).join("")}
                </tr>
              `).join("") : `
                <tr>
                  <td colspan="${orderedCols.length}" style="text-align:center; padding:32px; color:var(--text-muted);">
                    No matching queue records found.
                  </td>
                </tr>
              `}
            </tbody>
          </table>
        </div>
        <div class="table-footer">
          <span>Showing <strong>${formatNumber(rows.length)}</strong> of <strong>${formatNumber(state.queue.length)}</strong> rows</span>
          <span>Drag headers to reorder &bull; Click funnel icon for Excel-style filter</span>
        </div>
      </div>
    `;

    $("filterQueueProcess").addEventListener("change", (e) => { state.queueDraft.process = e.target.value; });
    $("filterQueuePartNumber").addEventListener("input", (e) => { state.queueDraft.partNumber = e.target.value; });
    $("filterQueueAoNo").addEventListener("input", (e) => { state.queueDraft.aoNo = e.target.value; });
    $("filterQueueAgent").addEventListener("change", (e) => { state.queueDraft.agent = e.target.value; });

    $("queueFilterForm").addEventListener("submit", (e) => {
      e.preventDefault();
      state.queueApplied = { ...state.queueDraft };
      state.queueHasInquired = true;
      closeColFilterMenu();
      closeColChooserMenu();
      renderProductionQueue(root);
      const count = getDisplayedQueue().length;
      showToast(`Found ${formatNumber(count)} matching record${count === 1 ? "" : "s"}`);
    });

    $("resetQueueFiltersBtn").addEventListener("click", () => {
      state.queueDraft = { process: "", partNumber: "", aoNo: "", agent: "" };
      state.queueApplied = { process: "", partNumber: "", aoNo: "", agent: "" };
      state.queueHasInquired = false;
      closeColFilterMenu();
      closeColChooserMenu();
      renderProductionQueue(root);
      showToast("Filters reset");
    });

    $("clearAllQueueColFiltersBtn")?.addEventListener("click", () => {
      state.queueColFilters = {};
      closeColFilterMenu();
      renderProductionQueue(root);
      showToast("All column filters cleared");
    });

    $("colChooserBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      openQueueColChooserMenu(e.currentTarget);
    });

    $("resetQueueColOrderBtn").addEventListener("click", () => {
      state.queueColOrder = DEFAULT_QUEUE_COLUMNS.map((c) => c.key);
      state.queueHiddenCols = [];
      state.activeQueueLayoutId = "";
      saveJson(STORAGE_KEYS.queueColOrder, state.queueColOrder);
      saveJson(STORAGE_KEYS.queueHiddenCols, state.queueHiddenCols);
      closeColChooserMenu();
      renderProductionQueue(root);
      showToast("Columns reset to default");
    });

    bindLayoutToolbarEvents("queue");

    root.querySelectorAll("[data-filter-col]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openQueueColFilterMenu(btn.dataset.filterCol, btn);
      });
    });

    root.querySelectorAll("th.draggable-col").forEach((th) => {
      th.addEventListener("dragstart", (e) => {
        if (e.target.closest(".col-filter-btn")) {
          e.preventDefault();
          return;
        }
        state.dragColKey = th.dataset.colKey;
        state.dragOutsideTable = false;
        state.dragDroppedInside = false;
        th.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", state.dragColKey);
        closeColFilterMenu();
        closeColChooserMenu();
      });

      th.addEventListener("dragend", () => {
        const draggedKey = state.dragColKey;
        const shouldHide = state.dragOutsideTable && !state.dragDroppedInside && draggedKey;

        state.dragColKey = null;
        state.dragOutsideTable = false;
        state.dragDroppedInside = false;

        hideDragRemoveIndicator();
        const tableCard = root.querySelector(".table-card");
        tableCard?.classList.remove("drag-outside-table");
        root.querySelectorAll("th.draggable-col").forEach((h) => {
          h.classList.remove("dragging", "drag-over-left", "drag-over-right");
        });

        if (shouldHide) {
          hideQueueColumnByKey(draggedKey);
        }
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
        state.dragDroppedInside = true;
        const targetKey = th.dataset.colKey;
        const sourceKey = state.dragColKey || e.dataTransfer.getData("text/plain");
        if (!sourceKey || sourceKey === targetKey) return;

        const rect = th.getBoundingClientRect();
        const insertAfter = e.clientX >= rect.left + rect.width / 2;
        const newOrder = state.queueColOrder.filter((k) => k !== sourceKey);
        const targetIdx = newOrder.indexOf(targetKey);
        newOrder.splice(insertAfter ? targetIdx + 1 : targetIdx, 0, sourceKey);
        state.queueColOrder = newOrder;
        saveJson(STORAGE_KEYS.queueColOrder, state.queueColOrder);
        hideDragRemoveIndicator();
        renderProductionQueue(root);
      });
    });
  }

  function renderLayoutToolbarHtml(target) {
    const cfg = getLayoutConfig(target);
    const layouts = cfg.getLayouts();
    const activeId = cfg.getActiveId();
    return `
      <select class="select layout-select" id="loadLayoutSelect" aria-label="Load saved layout" title="Load Layout">
        <option value="">Load Layout…</option>
        ${layouts.map((l) => `<option value="${escapeHtml(l.id)}" ${l.id === activeId ? "selected" : ""}>${escapeHtml(l.name)}</option>`).join("")}
      </select>
      <button class="btn btn-sm" type="button" id="saveLayoutBtn">Save Layout</button>
      <button class="btn btn-sm" type="button" id="layoutManagerBtn">Layout Manager${layouts.length ? ` (${layouts.length})` : ""}</button>
    `;
  }

  function bindLayoutToolbarEvents(target) {
    $("loadLayoutSelect")?.addEventListener("change", (e) => {
      const id = e.target.value;
      if (!id) return;
      applyLayout(target, id);
    });
    $("saveLayoutBtn")?.addEventListener("click", () => openLayoutModal(target, true));
    $("layoutManagerBtn")?.addEventListener("click", () => openLayoutModal(target, false));
  }

  function getLayoutConfig(target) {
    if (target === "queue") {
      return {
        title: "Production Queue & Aging Report",
        columns: DEFAULT_QUEUE_COLUMNS,
        layoutsKey: STORAGE_KEYS.queueLayouts,
        colOrderKey: STORAGE_KEYS.queueColOrder,
        hiddenColsKey: STORAGE_KEYS.queueHiddenCols,
        getLayouts: () => Array.isArray(state.queueLayouts) ? state.queueLayouts : [],
        setLayouts: (list) => { state.queueLayouts = list; saveJson(STORAGE_KEYS.queueLayouts, list); },
        getColOrder: () => state.queueColOrder,
        setColOrder: (arr) => { state.queueColOrder = arr; saveJson(STORAGE_KEYS.queueColOrder, arr); },
        getHiddenCols: () => Array.isArray(state.queueHiddenCols) ? state.queueHiddenCols : [],
        setHiddenCols: (arr) => { state.queueHiddenCols = arr; saveJson(STORAGE_KEYS.queueHiddenCols, arr); },
        getActiveId: () => state.activeQueueLayoutId,
        setActiveId: (id) => { state.activeQueueLayoutId = id; },
        rerender: () => renderProductionQueue($("pageContent"))
      };
    }
    return {
      title: "Customer Order Report",
      columns: DEFAULT_COLUMNS,
      layoutsKey: STORAGE_KEYS.customerLayouts,
      colOrderKey: STORAGE_KEYS.colOrder,
      hiddenColsKey: STORAGE_KEYS.hiddenCols,
      getLayouts: () => Array.isArray(state.customerLayouts) ? state.customerLayouts : [],
      setLayouts: (list) => { state.customerLayouts = list; saveJson(STORAGE_KEYS.customerLayouts, list); },
      getColOrder: () => state.colOrder,
      setColOrder: (arr) => { state.colOrder = arr; saveJson(STORAGE_KEYS.colOrder, arr); },
      getHiddenCols: () => Array.isArray(state.hiddenCols) ? state.hiddenCols : [],
      setHiddenCols: (arr) => { state.hiddenCols = arr; saveJson(STORAGE_KEYS.hiddenCols, arr); },
      getActiveId: () => state.activeCustomerLayoutId,
      setActiveId: (id) => { state.activeCustomerLayoutId = id; },
      rerender: () => renderCustomerOrders($("pageContent"))
    };
  }

  function sanitizeOrderForColumns(savedOrder, columns) {
    const defaultKeys = columns.map((c) => c.key);
    if (!Array.isArray(savedOrder)) return defaultKeys;
    const valid = savedOrder.filter((k) => defaultKeys.includes(k));
    defaultKeys.forEach((k) => {
      if (!valid.includes(k)) valid.push(k);
    });
    return valid;
  }

  function sanitizeHiddenForColumns(savedHidden, columns) {
    const defaultKeys = columns.map((c) => c.key);
    if (!Array.isArray(savedHidden)) return [];
    const valid = savedHidden.filter((k) => defaultKeys.includes(k));
    if (valid.length >= defaultKeys.length) valid.pop();
    return valid;
  }

  function applyLayout(target, layoutId) {
    const cfg = getLayoutConfig(target);
    const layout = cfg.getLayouts().find((l) => l.id === layoutId);
    if (!layout) {
      showToast("Layout not found");
      return;
    }
    cfg.setColOrder(sanitizeOrderForColumns(layout.colOrder, cfg.columns));
    cfg.setHiddenCols(sanitizeHiddenForColumns(layout.hiddenCols, cfg.columns));
    cfg.setActiveId(layout.id);
    closeColFilterMenu();
    closeColChooserMenu();
    cfg.rerender();
    showToast(`Loaded layout "${layout.name}"`);
  }

  function saveCurrentLayout(target, name) {
    const cleanName = String(name || "").trim();
    if (!cleanName) return;
    const cfg = getLayoutConfig(target);
    const layouts = cfg.getLayouts().slice();
    const existingIdx = layouts.findIndex((l) => l.name.toLowerCase() === cleanName.toLowerCase());
    const nowIso = new Date().toISOString();

    if (existingIdx !== -1) {
      layouts[existingIdx] = {
        ...layouts[existingIdx],
        name: cleanName,
        colOrder: cfg.getColOrder().slice(),
        hiddenCols: cfg.getHiddenCols().slice(),
        updatedAt: nowIso
      };
      cfg.setActiveId(layouts[existingIdx].id);
      showToast(`Updated layout "${cleanName}"`);
    } else {
      const entry = {
        id: "layout-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
        name: cleanName,
        colOrder: cfg.getColOrder().slice(),
        hiddenCols: cfg.getHiddenCols().slice(),
        updatedAt: nowIso
      };
      layouts.unshift(entry);
      cfg.setActiveId(entry.id);
      showToast(`Saved layout "${cleanName}"`);
    }
    cfg.setLayouts(layouts);
    renderLayoutManagerList();
    cfg.rerender();
  }

  function renderLayoutManagerList() {
    const target = state.layoutManagerTarget;
    const cfg = getLayoutConfig(target);
    const container = $("layoutListContainer");
    if (!container) return;

    const layouts = cfg.getLayouts();
    const totalCols = cfg.columns.length;
    if (!layouts.length) {
      container.innerHTML = `<div class="layout-empty">No saved layouts yet for <strong>${escapeHtml(cfg.title)}</strong>. Enter a name above and click <strong>Save Current</strong>.</div>`;
      return;
    }

    container.innerHTML = layouts.map((l) => {
      const hiddenLen = sanitizeHiddenForColumns(l.hiddenCols, cfg.columns).length;
      const visibleLen = totalCols - hiddenLen;
      const isActive = l.id === cfg.getActiveId();
      return `
        <div class="layout-item">
          <div class="layout-item-info">
            <div class="layout-item-name">${escapeHtml(l.name)}${isActive ? ` <span class="mfs-match-pill">Active</span>` : ""}</div>
            <div class="layout-item-meta">${visibleLen} of ${totalCols} columns visible &bull; Saved ${escapeHtml(formatTimestamp(l.updatedAt))}</div>
          </div>
          <div class="layout-item-actions">
            <button class="btn btn-primary btn-sm" type="button" data-lm-action="load" data-lm-id="${escapeHtml(l.id)}">Load</button>
            <button class="btn btn-sm" type="button" data-lm-action="update" data-lm-id="${escapeHtml(l.id)}" title="Overwrite with current column sequence &amp; visibility">Update</button>
            <button class="btn btn-sm" type="button" data-lm-action="rename" data-lm-id="${escapeHtml(l.id)}">Rename</button>
            <button class="btn btn-danger btn-sm" type="button" data-lm-action="delete" data-lm-id="${escapeHtml(l.id)}">Delete</button>
          </div>
        </div>
      `;
    }).join("");

    container.querySelectorAll("[data-lm-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const action = btn.dataset.lmAction;
        const id = btn.dataset.lmId;
        const list = cfg.getLayouts().slice();
        const idx = list.findIndex((item) => item.id === id);
        if (idx === -1) return;

        if (action === "load") {
          applyLayout(target, id);
          closeLayoutModal();
        } else if (action === "update") {
          list[idx] = {
            ...list[idx],
            colOrder: cfg.getColOrder().slice(),
            hiddenCols: cfg.getHiddenCols().slice(),
            updatedAt: new Date().toISOString()
          };
          cfg.setLayouts(list);
          cfg.setActiveId(id);
          renderLayoutManagerList();
          cfg.rerender();
          showToast(`Updated layout "${list[idx].name}"`);
        } else if (action === "rename") {
          const nextName = prompt("Rename layout:", list[idx].name);
          if (!nextName || !nextName.trim()) return;
          list[idx] = { ...list[idx], name: nextName.trim(), updatedAt: new Date().toISOString() };
          cfg.setLayouts(list);
          renderLayoutManagerList();
          cfg.rerender();
          showToast(`Renamed layout to "${nextName.trim()}"`);
        } else if (action === "delete") {
          if (!confirm(`Delete layout "${list[idx].name}"?`)) return;
          const removedName = list[idx].name;
          list.splice(idx, 1);
          cfg.setLayouts(list);
          if (cfg.getActiveId() === id) cfg.setActiveId("");
          renderLayoutManagerList();
          cfg.rerender();
          showToast(`Deleted layout "${removedName}"`);
        }
      });
    });
  }

  function openLayoutModal(target, focusInput) {
    state.layoutManagerTarget = target;
    const cfg = getLayoutConfig(target);
    closeColFilterMenu();
    closeColChooserMenu();
    $("layoutModalTitle").textContent = `Layout Manager — ${cfg.title}`;
    $("layoutModalSubtitle").textContent = "Save, load, update, rename, or delete column sequence and visibility preferences.";
    $("layoutNameInput").value = "";
    renderLayoutManagerList();
    $("layoutModalBackdrop").classList.add("open");
    if (focusInput) setTimeout(() => $("layoutNameInput").focus(), 40);
  }

  function closeLayoutModal() {
    $("layoutModalBackdrop").classList.remove("open");
  }

  // =========================================================================
  // Summary Page (Agent breakdown + placeholder rows for future specs)
  // =========================================================================
  function renderSummary(root) {
    if (!state.uploads.outstandingSO || !state.orders.length) {
      root.innerHTML = `
        <div class="view-header">
          <div>
            <h1>Summary</h1>
            <p>Upload your <strong>OutstandingSO.xls</strong> (and optionally <strong>AssemblyProcess.xls</strong>) to view agent summary metrics.</p>
          </div>
        </div>
        <div class="empty-state">
          <h3>No OutstandingSO file uploaded yet</h3>
          <p>Click below (or use <strong>Upload Excel Files</strong> in the sidebar) to load <strong>OutstandingSO.xls</strong> and <strong>AssemblyProcess.xls</strong>.</p>
          <button class="btn btn-primary" type="button" id="emptySummaryUploadCta" style="margin-top:12px;">Upload Excel Files</button>
        </div>
      `;
      $("emptySummaryUploadCta").addEventListener("click", openUploadModal);
      return;
    }

    // Build agent list from uploaded OutstandingSO.xls
    const agents = Array.from(new Set(state.orders.map((r) => String(r.agent || "").trim()).filter(Boolean))).sort();

    // Precompute AssemblyProcess Qty sum grouped by 4-char code after MFS
    const apQtyByMfs = new Map();
    state.queue.forEach((apRow) => {
      const code = extractMfsCode(apRow.description);
      if (!code) return;
      apQtyByMfs.set(code, (apQtyByMfs.get(code) || 0) + (Number(apRow.qty) || 0));
    });

    const statsByAgent = agents.map((agent) => {
      const agentOrders = state.orders.filter((r) => String(r.agent || "").trim() === agent);
      const customerOrderQty = agentOrders.reduce((sum, r) => sum + (Number(r.remainingQty) || 0), 0);
      const pnSet = new Set();
      agentOrders.forEach((r) => {
        const code = extractMfsCode(r.item);
        if (code) pnSet.add(code);
      });
      let productionAoQty = 0;
      pnSet.forEach((code) => {
        productionAoQty += apQtyByMfs.get(code) || 0;
      });
      return {
        agent,
        customerOrderQty,
        countOfPn: pnSet.size,
        productionAoQty
      };
    });

    const blankRows = (label) => `
      <tr>
        <td class="summary-label-cell">${escapeHtml(label)}</td>
        ${agents.map(() => `<td class="summary-value-cell"></td>`).join("")}
      </tr>
    `;

    const spacerRow = `
      <tr class="summary-spacer-row">
        <td colspan="${agents.length + 1}"></td>
      </tr>
    `;

    const hasAp = Boolean(state.uploads.assemblyProcess && state.queue.length);

    root.innerHTML = `
      <div class="view-header">
        <div>
          <h1>Summary</h1>
          <p>Source: <strong>${escapeHtml(state.uploads.outstandingSO.name)}</strong>${hasAp ? ` &amp; <strong>${escapeHtml(state.uploads.assemblyProcess.name)}</strong>` : " (upload AssemblyProcess.xls to calculate Production AO Qty)"}</p>
        </div>
      </div>

      <div class="summary-table-card">
        <table class="summary-table" aria-label="Summary by Agent">
          <thead>
            <tr class="summary-title-row">
              <th colspan="${agents.length + 1}">Summary</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="summary-label-cell">Agent</td>
              ${statsByAgent.map((s) => `<td class="summary-agent-cell">${escapeHtml(s.agent)}</td>`).join("")}
            </tr>
            <tr>
              <td class="summary-label-cell">Customer Order Qty</td>
              ${statsByAgent.map((s) => `<td class="summary-value-cell">${formatNumber(s.customerOrderQty)}</td>`).join("")}
            </tr>
            <tr>
              <td class="summary-label-cell">Count of PN</td>
              ${statsByAgent.map((s) => `<td class="summary-value-cell">${formatNumber(s.countOfPn)}</td>`).join("")}
            </tr>
            <tr>
              <td class="summary-label-cell">Production AO Qty</td>
              ${statsByAgent.map((s) => `<td class="summary-value-cell">${hasAp ? formatNumber(s.productionAoQty) : "—"}</td>`).join("")}
            </tr>
            ${spacerRow}
            ${blankRows("Point Mill AO Qty")}
            ${blankRows("Point Mill PN")}
            ${spacerRow}
            ${blankRows("Flank Mill AO Qty")}
            ${blankRows("Flank Mill PN")}
            ${spacerRow}
            ${blankRows("Through Bore AO Qty")}
            ${blankRows("Through Bore PN")}
            ${spacerRow}
            ${blankRows("Threaded Bore AO Qty")}
            ${blankRows("Threaded Bore PN")}
            ${spacerRow}
            ${blankRows("Boreless Bore AO Qty")}
            ${blankRows("Boreless Bore PN")}
          </tbody>
        </table>
      </div>
    `;
  }

  // Empty placeholder page for the remaining 2 tabs
  function renderEmptyTab(root) {
    root.innerHTML = `<div class="blank-tab-page" aria-label="Empty page"></div>`;
  }

  function render() {
    const root = $("pageContent");
    if (state.view === "dashboard") renderDashboard(root);
    else if (state.view === "customer-orders") renderCustomerOrders(root);
    else if (state.view === "production-queue") renderProductionQueue(root);
    else if (state.view === "summary") renderSummary(root);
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
        state.queueColFilters = {};
        saveJson(STORAGE_KEYS.queue, state.queue);
      }

      updateSidebarState();
      updateUploadModalUI();
      if (state.view === "customer-orders") renderCustomerOrders($("pageContent"));
      else if (state.view === "production-queue") renderProductionQueue($("pageContent"));
      else if (state.view === "summary") renderSummary($("pageContent"));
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
      state.queueColFilters = {};
      localStorage.removeItem(STORAGE_KEYS.queue);
    }

    updateSidebarState();
    updateUploadModalUI();
    if (state.view === "customer-orders") renderCustomerOrders($("pageContent"));
    else if (state.view === "production-queue") renderProductionQueue($("pageContent"));
    else if (state.view === "summary") renderSummary($("pageContent"));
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

    // Track dragging a column header outside the table to hide it
    document.addEventListener("dragover", (e) => {
      if (!state.dragColKey) return;
      const tableCard = document.querySelector(".table-card");
      if (!tableCard) return;
      const rect = tableCard.getBoundingClientRect();
      const pad = 16;
      const outside =
        e.clientX < rect.left - pad ||
        e.clientX > rect.right + pad ||
        e.clientY < rect.top - pad ||
        e.clientY > rect.bottom + pad;

      state.dragOutsideTable = outside;
      tableCard.classList.toggle("drag-outside-table", outside);

      const badge = $("dragRemoveBadge");
      if (outside) {
        e.preventDefault();
        const colList = state.view === "production-queue" ? DEFAULT_QUEUE_COLUMNS : DEFAULT_COLUMNS;
        const colDef = colList.find((c) => c.key === state.dragColKey);
        $("dragRemoveText").textContent = `Release to hide "${colDef?.label || state.dragColKey}"`;
        badge.style.display = "inline-flex";
        badge.style.left = Math.min(window.innerWidth - 220, Math.max(8, e.clientX)) + "px";
        badge.style.top = Math.min(window.innerHeight - 48, Math.max(8, e.clientY)) + "px";
      } else {
        badge.style.display = "none";
      }
    });

    // Close popups on Escape or outside click
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeColFilterMenu();
        closeColChooserMenu();
        closeLayoutModal();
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

    // Layout Manager modal
    $("closeLayoutModalBtn")?.addEventListener("click", closeLayoutModal);
    $("doneLayoutModalBtn")?.addEventListener("click", closeLayoutModal);
    $("layoutModalBackdrop")?.addEventListener("click", (e) => {
      if (e.target === $("layoutModalBackdrop")) closeLayoutModal();
    });
    $("saveLayoutForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("layoutNameInput");
      const name = input.value.trim();
      if (!name) return;
      saveCurrentLayout(state.layoutManagerTarget, name);
      input.value = "";
    });

    // GitHub modal (trigger buttons removed)
    $("openGithubBtn")?.addEventListener("click", openGithubModal);
    $("topbarGithubBtn")?.addEventListener("click", openGithubModal);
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

    // Keep --topbar-height synced with actual rendered topbar height so sticky table headers sit flush below it
    const topbarEl = document.querySelector(".topbar");
    const syncTopbarHeight = () => {
      if (topbarEl) {
        document.documentElement.style.setProperty("--topbar-height", Math.round(topbarEl.getBoundingClientRect().height) + "px");
      }
    };
    syncTopbarHeight();
    if (window.ResizeObserver && topbarEl) {
      new ResizeObserver(syncTopbarHeight).observe(topbarEl);
    }
    window.addEventListener("resize", syncTopbarHeight);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
