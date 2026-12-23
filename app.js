(function () {
  "use strict";

  const STORAGE_KEYS = {
    orders: "oms_customer_orders_v1",
    queue: "oms_production_queue_v1",
    salesNotes: "oms_sales_notes_v1",
    productionNotes: "oms_production_notes_v1",
    githubUrl: "oms_github_repo_url_v1"
  };

  const seed = window.OMS_SEED_DATA || {
    snapshotDate: "2026-12-23",
    customerOrders: [],
    productionQueue: [],
    salesNotes: [],
    productionNotes: []
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return structuredClone(fallback);
      const parsed = JSON.parse(raw);
      return Array.isArray(fallback) && !Array.isArray(parsed)
        ? structuredClone(fallback)
        : parsed;
    } catch {
      return structuredClone(fallback);
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      showToast("Storage quota reached. Export a backup first.");
    }
  }

  const state = {
    view: "dashboard",
    orders: loadJson(STORAGE_KEYS.orders, seed.customerOrders),
    queue: loadJson(STORAGE_KEYS.queue, seed.productionQueue),
    salesNotes: loadJson(STORAGE_KEYS.salesNotes, seed.salesNotes),
    productionNotes: loadJson(STORAGE_KEYS.productionNotes, seed.productionNotes),
    githubUrl: localStorage.getItem(STORAGE_KEYS.githubUrl) || "",

    orderFilters: { search: "", agent: "all", status: "all", sortKey: "docDate", sortDir: "desc" },
    queueFilters: { search: "", process: "all", status: "all", aging: "all", sortKey: "pendingDays", sortDir: "desc" },
    noteFilters: { search: "", priority: "all", status: "open" },

    editingNote: null,
    editingNoteType: "sales",
    importTarget: null
  };

  // Helpers
  const $ = (id) => document.getElementById(id);

  function escapeHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatNumber(n) {
    const num = Number(n) || 0;
    return num.toLocaleString("en-US");
  }

  function formatCurrency(n) {
    const num = Number(n) || 0;
    return "$" + num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatDateShort(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  }

  function parseDocDate(ddmmyyyy) {
    const parts = String(ddmmyyyy || "").split("/");
    if (parts.length !== 3) return 0;
    return new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0])).getTime() || 0;
  }

  function parseUsDate(mmddyyyy) {
    const parts = String(mmddyyyy || "").split("/");
    if (parts.length !== 3) return 0;
    return new Date(Number(parts[2]), Number(parts[0]) - 1, Number(parts[1])).getTime() || 0;
  }

  function showToast(msg) {
    const container = $("toastContainer");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3000);
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function parseCsvLine(line) {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  function parseCsv(text) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) return [];
    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
    return lines.slice(1).map((line) => {
      const vals = parseCsvLine(line);
      const row = {};
      headers.forEach((h, i) => {
        row[h] = vals[i] ?? "";
      });
      return row;
    });
  }

  function toCsvCell(v) {
    const s = String(v ?? "");
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  // Inline SVG icons for the Big Icon cards
  const ICONS = {
    orders: `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`,
    queue: `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>`,
    salesNotes: `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="8" y1="9" x2="16" y2="9"/><line x1="8" y1="13" x2="13" y2="13"/></svg>`,
    prodNotes: `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/></svg>`,
    search: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`
  };

  // Sidebar & Header Sync
  function updateSidebarBadges() {
    $("navCountOrders").textContent = formatNumber(state.orders.length);
    $("navCountQueue").textContent = formatNumber(state.queue.length);
    const openSales = state.salesNotes.filter((n) => !n.resolved).length;
    const openProd = state.productionNotes.filter((n) => !n.resolved).length;
    $("navCountSalesNotes").textContent = formatNumber(openSales);
    $("navCountProdNotes").textContent = formatNumber(openProd);

    document.querySelectorAll("#sidebarNav .nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === state.view);
    });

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
    state.noteFilters = { search: "", priority: "all", status: "open" };
    closeMobileSidebar();
    updateSidebarBadges();
    updateBreadcrumb();
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  // Dashboard Home (Big Icon Selection in the Middle)
  function renderDashboard(root) {
    const totalRemainingQty = state.orders.reduce((s, r) => s + (Number(r.remainingQty) || 0), 0);
    const totalValue = state.orders.reduce((s, r) => s + (Number(r.remainingQty) || 0) * (Number(r.unitPrice) || 0), 0);
    const criticalJobs = state.queue.filter((r) => Number(r.pendingDays) > 180).length;
    const avgAging = state.queue.length
      ? Math.round(state.queue.reduce((s, r) => s + (Number(r.pendingDays) || 0), 0) / state.queue.length)
      : 0;
    const openSales = state.salesNotes.filter((n) => !n.resolved).length;
    const openProd = state.productionNotes.filter((n) => !n.resolved).length;

    root.innerHTML = `
      <div class="dashboard-home">
        <div class="dashboard-hero">
          <h1>Order Management System</h1>
          <p>Select a module below or use the sidebar to review customer orders, monitor production aging, and share team notes offline.</p>
        </div>

        <div class="big-icon-grid">
          <button class="big-icon-card tone-blue" type="button" data-open-view="customer-orders">
            <span class="big-icon-wrap" aria-hidden="true">${ICONS.orders}</span>
            <h2 class="big-icon-title">Customer Order Report</h2>
            <p class="big-icon-desc">Track open sales orders, remaining quantities, customers, and unit pricing.</p>
            <span class="big-icon-meta">${formatNumber(state.orders.length)} Order Lines &bull; ${formatNumber(totalRemainingQty)} pcs open</span>
          </button>

          <button class="big-icon-card tone-amber" type="button" data-open-view="production-queue">
            <span class="big-icon-wrap" aria-hidden="true">${ICONS.queue}</span>
            <h2 class="big-icon-title">Production Queue &amp; Aging Report</h2>
            <p class="big-icon-desc">Monitor assembly queue stages, idle vs. started jobs, and pending days.</p>
            <span class="big-icon-meta">${formatNumber(state.queue.length)} Jobs &bull; ${formatNumber(criticalJobs)} aged &gt;180d</span>
          </button>

          <button class="big-icon-card tone-emerald" type="button" data-open-view="sales-notes">
            <span class="big-icon-wrap" aria-hidden="true">${ICONS.salesNotes}</span>
            <h2 class="big-icon-title">Sales Team note</h2>
            <p class="big-icon-desc">Record customer follow-ups, shipment priorities, and SO references.</p>
            <span class="big-icon-meta">${formatNumber(openSales)} Active Notes</span>
          </button>

          <button class="big-icon-card tone-violet" type="button" data-open-view="production-notes">
            <span class="big-icon-wrap" aria-hidden="true">${ICONS.prodNotes}</span>
            <h2 class="big-icon-title">Production Team note</h2>
            <p class="big-icon-desc">Log shop-floor bottlenecks, shift handovers, and QA hold reminders.</p>
            <span class="big-icon-meta">${formatNumber(openProd)} Active Notes</span>
          </button>
        </div>

        <div class="dashboard-summary-strip">
          <div class="mini-stat">
            <div class="mini-stat-label">Open Order Value</div>
            <div class="mini-stat-value">${formatCurrency(totalValue)}</div>
          </div>
          <div class="mini-stat">
            <div class="mini-stat-label">Avg Production Aging</div>
            <div class="mini-stat-value">${avgAging} days</div>
          </div>
          <div class="mini-stat">
            <div class="mini-stat-label">Active Team Notes</div>
            <div class="mini-stat-value">${formatNumber(openSales + openProd)}</div>
          </div>
          <div class="mini-stat">
            <div class="mini-stat-label">Data Snapshot</div>
            <div class="mini-stat-value">${escapeHtml(seed.snapshotDate)}</div>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-open-view]").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.dataset.openView));
    });
  }

  // Customer Order Report
  function getFilteredOrders() {
    const { search, agent, status, sortKey, sortDir } = state.orderFilters;
    const q = search.trim().toLowerCase();
    const list = state.orders.filter((r) => {
      if (agent !== "all" && r.agent !== agent) return false;
      const isFull = Number(r.remainingQty) >= Number(r.qty);
      if (status === "full" && !isFull) return false;
      if (status === "partial" && isFull) return false;
      if (q) {
        const hay = `${r.docNo} ${r.agent} ${r.debtor} ${r.item}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      let av = a[sortKey];
      let bv = b[sortKey];
      if (sortKey === "docDate") {
        av = parseDocDate(a.docDate);
        bv = parseDocDate(b.docDate);
      } else if (sortKey === "value") {
        av = (Number(a.remainingQty) || 0) * (Number(a.unitPrice) || 0);
        bv = (Number(b.remainingQty) || 0) * (Number(b.unitPrice) || 0);
      } else if (typeof av === "number" || ["qty", "remainingQty", "unitPrice"].includes(sortKey)) {
        av = Number(av) || 0;
        bv = Number(bv) || 0;
      } else {
        av = String(av || "").toLowerCase();
        bv = String(bv || "").toLowerCase();
      }
      if (av < bv) return sortDir === "asc" ? -1 : 1;
      if (av > bv) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
    return list;
  }

  function renderCustomerOrders(root) {
    const agents = Array.from(new Set(state.orders.map((r) => r.agent).filter(Boolean))).sort();
    const rows = getFilteredOrders();
    const totalRemaining = rows.reduce((s, r) => s + (Number(r.remainingQty) || 0), 0);
    const totalValue = rows.reduce((s, r) => s + (Number(r.remainingQty) || 0) * (Number(r.unitPrice) || 0), 0);
    const uniqueCustomers = new Set(rows.map((r) => r.debtor)).size;

    const arrow = (key) => state.orderFilters.sortKey === key ? (state.orderFilters.sortDir === "asc" ? " ▲" : " ▼") : "";

    root.innerHTML = `
      <div class="view-header">
        <div>
          <h1>Customer Order Report</h1>
          <p>Source: OutstandingSO.xls snapshot &bull; Stored locally for offline viewing</p>
        </div>
        <div class="view-actions">
          <button class="btn btn-sm" type="button" id="importOrdersBtn">Import CSV / JSON</button>
          <button class="btn btn-sm" type="button" id="exportOrdersCsvBtn">Export CSV</button>
          <button class="btn btn-sm" type="button" id="printViewBtn">Print</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Order Lines</div>
          <div class="kpi-value">${formatNumber(rows.length)}</div>
          <div class="kpi-sub">of ${formatNumber(state.orders.length)} total</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Remaining Qty</div>
          <div class="kpi-value">${formatNumber(totalRemaining)}</div>
          <div class="kpi-sub">pieces pending delivery</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Remaining Value</div>
          <div class="kpi-value">${formatCurrency(totalValue)}</div>
          <div class="kpi-sub">based on unit price</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Unique Customers</div>
          <div class="kpi-value">${formatNumber(uniqueCustomers)}</div>
          <div class="kpi-sub">active debtors shown</div>
        </div>
      </div>

      <div class="toolbar">
        <div class="search-wrap">
          ${ICONS.search}
          <input class="input" id="orderSearchInput" type="search" placeholder="Search Doc No, customer, item, or agent..." value="${escapeHtml(state.orderFilters.search)}" />
        </div>
        <select class="select" id="orderAgentSelect" aria-label="Filter by Agent">
          <option value="all">All Agents</option>
          ${agents.map((a) => `<option value="${escapeHtml(a)}" ${state.orderFilters.agent === a ? "selected" : ""}>${escapeHtml(a)}</option>`).join("")}
        </select>
        <select class="select" id="orderStatusSelect" aria-label="Filter by Fulfillment">
          <option value="all" ${state.orderFilters.status === "all" ? "selected" : ""}>All Status</option>
          <option value="full" ${state.orderFilters.status === "full" ? "selected" : ""}>Fully Open</option>
          <option value="partial" ${state.orderFilters.status === "partial" ? "selected" : ""}>Partially Shipped</option>
        </select>
      </div>

      <div class="table-card">
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th data-sort="docNo">Doc No${arrow("docNo")}</th>
                <th data-sort="docDate">Doc Date${arrow("docDate")}</th>
                <th data-sort="agent">Agent${arrow("agent")}</th>
                <th data-sort="debtor">Customer${arrow("debtor")}</th>
                <th data-sort="item">Item Description${arrow("item")}</th>
                <th class="num" data-sort="qty">Qty${arrow("qty")}</th>
                <th class="num" data-sort="remainingQty">Remaining${arrow("remainingQty")}</th>
                <th class="num" data-sort="unitPrice">Unit Price${arrow("unitPrice")}</th>
                <th class="num" data-sort="value">Open Value${arrow("value")}</th>
              </tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map((r) => {
                const openVal = (Number(r.remainingQty) || 0) * (Number(r.unitPrice) || 0);
                const partial = Number(r.remainingQty) < Number(r.qty);
                return `
                  <tr>
                    <td><span class="doc-code">${escapeHtml(r.docNo)}</span></td>
                    <td>${escapeHtml(r.docDate)}</td>
                    <td><span class="pill pill-slate">${escapeHtml(r.agent)}</span></td>
                    <td class="cell-wrap">${escapeHtml(r.debtor)}</td>
                    <td class="cell-wrap">${escapeHtml(r.item)}</td>
                    <td class="num">${formatNumber(r.qty)}</td>
                    <td class="num">
                      <span class="pill ${partial ? "pill-blue" : "pill-amber"}">${formatNumber(r.remainingQty)}</span>
                    </td>
                    <td class="num">${formatCurrency(r.unitPrice)}</td>
                    <td class="num"><strong>${formatCurrency(openVal)}</strong></td>
                  </tr>
                `;
              }).join("") : `<tr><td colspan="9" style="text-align:center; padding:32px; color:var(--text-muted);">No matching orders found.</td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="table-footer">
          <span>Showing ${formatNumber(rows.length)} of ${formatNumber(state.orders.length)} customer order lines</span>
          <span>Click any column header to sort</span>
        </div>
      </div>
    `;

    $("orderSearchInput").addEventListener("input", (e) => {
      state.orderFilters.search = e.target.value;
      renderCustomerOrders(root);
      const inp = $("orderSearchInput");
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    });
    $("orderAgentSelect").addEventListener("change", (e) => {
      state.orderFilters.agent = e.target.value;
      renderCustomerOrders(root);
    });
    $("orderStatusSelect").addEventListener("change", (e) => {
      state.orderFilters.status = e.target.value;
      renderCustomerOrders(root);
    });
    root.querySelectorAll("th[data-sort]").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (state.orderFilters.sortKey === key) {
          state.orderFilters.sortDir = state.orderFilters.sortDir === "asc" ? "desc" : "asc";
        } else {
          state.orderFilters.sortKey = key;
          state.orderFilters.sortDir = ["qty", "remainingQty", "unitPrice", "value", "docDate"].includes(key) ? "desc" : "asc";
        }
        renderCustomerOrders(root);
      });
    });
    $("importOrdersBtn").addEventListener("click", () => triggerImport("orders"));
    $("exportOrdersCsvBtn").addEventListener("click", () => exportOrdersCsv(rows));
    $("printViewBtn").addEventListener("click", () => window.print());
  }

  function exportOrdersCsv(rows) {
    const header = ["Doc No", "Doc Date", "Agent", "Debtor Name", "Item Description", "Qty", "Remaining Qty", "Smallest Unit Price"];
    const lines = [header.join(",")];
    rows.forEach((r) => {
      lines.push([r.docNo, r.docDate, r.agent, r.debtor, r.item, r.qty, r.remainingQty, r.unitPrice].map(toCsvCell).join(","));
    });
    downloadFile("customer-order-report.csv", lines.join("\r\n"), "text/csv;charset=utf-8");
    showToast("Exported customer-order-report.csv");
  }

  // Production Queue & Aging Report
  function getFilteredQueue() {
    const { search, process, status, aging, sortKey, sortDir } = state.queueFilters;
    const q = search.trim().toLowerCase();
    const list = state.queue.filter((r) => {
      const days = Number(r.pendingDays) || 0;
      if (process !== "all" && r.process !== process) return false;
      if (status !== "all" && r.status !== status) return false;
      if (aging === "0-90" && days > 90) return false;
      if (aging === "91-120" && (days < 91 || days > 120)) return false;
      if (aging === "121-180" && (days < 121 || days > 180)) return false;
      if (aging === "181+" && days <= 180) return false;
      if (q) {
        const hay = `${r.aoNo} ${r.apNo} ${r.process} ${r.description} ${r.apUser}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      let av = a[sortKey];
      let bv = b[sortKey];
      if (sortKey === "createdTime") {
        av = parseUsDate(a.createdTime);
        bv = parseUsDate(b.createdTime);
      } else if (["pendingDays", "aoQty", "qty"].includes(sortKey)) {
        av = Number(av) || 0;
        bv = Number(bv) || 0;
      } else {
        av = String(av || "").toLowerCase();
        bv = String(bv || "").toLowerCase();
      }
      if (av < bv) return sortDir === "asc" ? -1 : 1;
      if (av > bv) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
    return list;
  }

  function renderProductionQueue(root) {
    const processes = Array.from(new Set(state.queue.map((r) => r.process).filter(Boolean))).sort();
    const rows = getFilteredQueue();
    const totalQueue = state.queue.length || 1;

    const idleCount = rows.filter((r) => r.status === "Idle").length;
    const startCount = rows.filter((r) => r.status === "Start").length;
    const avgDays = rows.length
      ? Math.round(rows.reduce((s, r) => s + (Number(r.pendingDays) || 0), 0) / rows.length)
      : 0;
    const criticalCount = rows.filter((r) => Number(r.pendingDays) > 180).length;

    const b1 = state.queue.filter((r) => Number(r.pendingDays) <= 90).length;
    const b2 = state.queue.filter((r) => Number(r.pendingDays) >= 91 && Number(r.pendingDays) <= 120).length;
    const b3 = state.queue.filter((r) => Number(r.pendingDays) >= 121 && Number(r.pendingDays) <= 180).length;
    const b4 = state.queue.filter((r) => Number(r.pendingDays) > 180).length;

    const arrow = (key) => state.queueFilters.sortKey === key ? (state.queueFilters.sortDir === "asc" ? " ▲" : " ▼") : "";

    root.innerHTML = `
      <div class="view-header">
        <div>
          <h1>Production Queue &amp; Aging Report</h1>
          <p>Source: AssemblyProcess.xls snapshot &bull; Click an aging bucket to filter</p>
        </div>
        <div class="view-actions">
          <button class="btn btn-sm" type="button" id="importQueueBtn">Import CSV / JSON</button>
          <button class="btn btn-sm" type="button" id="exportQueueCsvBtn">Export CSV</button>
          <button class="btn btn-sm" type="button" id="printQueueBtn">Print</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Queued Jobs</div>
          <div class="kpi-value">${formatNumber(rows.length)}</div>
          <div class="kpi-sub">${formatNumber(idleCount)} Idle &bull; ${formatNumber(startCount)} Start</div>
        </div>
        <div class="kpi-card warn">
          <div class="kpi-label">Idle Jobs</div>
          <div class="kpi-value">${formatNumber(idleCount)}</div>
          <div class="kpi-sub">waiting to start</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Avg Pending Days</div>
          <div class="kpi-value">${avgDays}d</div>
          <div class="kpi-sub">across filtered jobs</div>
        </div>
        <div class="kpi-card alert">
          <div class="kpi-label">Critical Aging (&gt;180d)</div>
          <div class="kpi-value">${formatNumber(criticalCount)}</div>
          <div class="kpi-sub">priority review needed</div>
        </div>
      </div>

      <div class="aging-panel">
        <div class="aging-panel-title">
          <span>Queue Aging Distribution</span>
          ${state.queueFilters.aging !== "all" ? `<button class="btn btn-sm" type="button" id="clearAgingFilterBtn">Clear Aging Filter</button>` : `<span style="font-size:12px; color:var(--text-muted); font-weight:500;">All jobs shown</span>`}
        </div>
        <div class="aging-bars">
          <div class="aging-bucket" data-aging="0-90">
            <div class="aging-bucket-top"><span>0–90 days</span><span>${b1}</span></div>
            <div class="aging-track"><div class="aging-fill low" style="width:${Math.round((b1 / totalQueue) * 100)}%"></div></div>
          </div>
          <div class="aging-bucket" data-aging="91-120">
            <div class="aging-bucket-top"><span>91–120 days</span><span>${b2}</span></div>
            <div class="aging-track"><div class="aging-fill mid" style="width:${Math.round((b2 / totalQueue) * 100)}%"></div></div>
          </div>
          <div class="aging-bucket" data-aging="121-180">
            <div class="aging-bucket-top"><span>121–180 days</span><span>${b3}</span></div>
            <div class="aging-track"><div class="aging-fill high" style="width:${Math.round((b3 / totalQueue) * 100)}%"></div></div>
          </div>
          <div class="aging-bucket" data-aging="181+">
            <div class="aging-bucket-top"><span>&gt;180 days</span><span>${b4}</span></div>
            <div class="aging-track"><div class="aging-fill critical" style="width:${Math.round((b4 / totalQueue) * 100)}%"></div></div>
          </div>
        </div>
      </div>

      <div class="toolbar">
        <div class="search-wrap">
          ${ICONS.search}
          <input class="input" id="queueSearchInput" type="search" placeholder="Search AO No, AP No, description, or user..." value="${escapeHtml(state.queueFilters.search)}" />
        </div>
        <select class="select" id="queueProcessSelect" aria-label="Filter by Process">
          <option value="all">All Processes</option>
          ${processes.map((p) => `<option value="${escapeHtml(p)}" ${state.queueFilters.process === p ? "selected" : ""}>${escapeHtml(p)}</option>`).join("")}
        </select>
        <select class="select" id="queueStatusSelect" aria-label="Filter by Status">
          <option value="all" ${state.queueFilters.status === "all" ? "selected" : ""}>All Status</option>
          <option value="Idle" ${state.queueFilters.status === "Idle" ? "selected" : ""}>Idle</option>
          <option value="Start" ${state.queueFilters.status === "Start" ? "selected" : ""}>Start</option>
        </select>
      </div>

      <div class="table-card">
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th data-sort="aoNo">AO No${arrow("aoNo")}</th>
                <th data-sort="apNo">AP No.${arrow("apNo")}</th>
                <th data-sort="process">Process${arrow("process")}</th>
                <th data-sort="description">Description${arrow("description")}</th>
                <th data-sort="status">Status${arrow("status")}</th>
                <th class="num" data-sort="aoQty">AO Qty${arrow("aoQty")}</th>
                <th class="num" data-sort="qty">Qty${arrow("qty")}</th>
                <th data-sort="createdTime">Created${arrow("createdTime")}</th>
                <th data-sort="apUser">AP User${arrow("apUser")}</th>
                <th class="num" data-sort="pendingDays">Pending Days${arrow("pendingDays")}</th>
              </tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map((r) => {
                const days = Number(r.pendingDays) || 0;
                const agePill = days > 180 ? "pill-rose" : days > 120 ? "pill-amber" : days > 90 ? "pill-blue" : "pill-green";
                const statusPill = r.status === "Start" ? "pill-green" : "pill-slate";
                return `
                  <tr>
                    <td><span class="doc-code">${escapeHtml(r.aoNo)}</span></td>
                    <td>${escapeHtml(r.apNo)}</td>
                    <td>${escapeHtml(r.process)}</td>
                    <td class="cell-wrap">${escapeHtml(r.description)}</td>
                    <td><span class="pill ${statusPill}">${escapeHtml(r.status)}</span></td>
                    <td class="num">${formatNumber(r.aoQty)}</td>
                    <td class="num">${formatNumber(r.qty)}</td>
                    <td>${escapeHtml(r.createdTime)}</td>
                    <td>${escapeHtml(r.apUser)}</td>
                    <td class="num"><span class="pill ${agePill}">${days}d</span></td>
                  </tr>
                `;
              }).join("") : `<tr><td colspan="10" style="text-align:center; padding:32px; color:var(--text-muted);">No matching jobs found.</td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="table-footer">
          <span>Showing ${formatNumber(rows.length)} of ${formatNumber(state.queue.length)} production queue items</span>
          <span>Click any column header to sort</span>
        </div>
      </div>
    `;

    $("queueSearchInput").addEventListener("input", (e) => {
      state.queueFilters.search = e.target.value;
      renderProductionQueue(root);
      const inp = $("queueSearchInput");
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    });
    $("queueProcessSelect").addEventListener("change", (e) => {
      state.queueFilters.process = e.target.value;
      renderProductionQueue(root);
    });
    $("queueStatusSelect").addEventListener("change", (e) => {
      state.queueFilters.status = e.target.value;
      renderProductionQueue(root);
    });
    root.querySelectorAll(".aging-bucket").forEach((el) => {
      el.addEventListener("click", () => {
        const val = el.dataset.aging;
        state.queueFilters.aging = state.queueFilters.aging === val ? "all" : val;
        renderProductionQueue(root);
      });
    });
    $("clearAgingFilterBtn")?.addEventListener("click", () => {
      state.queueFilters.aging = "all";
      renderProductionQueue(root);
    });
    root.querySelectorAll("th[data-sort]").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (state.queueFilters.sortKey === key) {
          state.queueFilters.sortDir = state.queueFilters.sortDir === "asc" ? "desc" : "asc";
        } else {
          state.queueFilters.sortKey = key;
          state.queueFilters.sortDir = ["pendingDays", "aoQty", "qty", "createdTime"].includes(key) ? "desc" : "asc";
        }
        renderProductionQueue(root);
      });
    });
    $("importQueueBtn").addEventListener("click", () => triggerImport("queue"));
    $("exportQueueCsvBtn").addEventListener("click", () => exportQueueCsv(rows));
    $("printQueueBtn").addEventListener("click", () => window.print());
  }

  function exportQueueCsv(rows) {
    const header = ["AO No", "AP No.", "Process", "Description", "Status", "AO Qty", "Qty", "Created Time", "AP User", "Pending Days"];
    const lines = [header.join(",")];
    rows.forEach((r) => {
      lines.push([r.aoNo, r.apNo, r.process, r.description, r.status, r.aoQty, r.qty, r.createdTime, r.apUser, r.pendingDays].map(toCsvCell).join(","));
    });
    downloadFile("production-queue-aging.csv", lines.join("\r\n"), "text/csv;charset=utf-8");
    showToast("Exported production-queue-aging.csv");
  }

  // Team Notes (Sales & Production)
  function getNoteCollection(type) {
    return type === "sales" ? state.salesNotes : state.productionNotes;
  }

  function saveNoteCollection(type) {
    if (type === "sales") saveJson(STORAGE_KEYS.salesNotes, state.salesNotes);
    else saveJson(STORAGE_KEYS.productionNotes, state.productionNotes);
    updateSidebarBadges();
  }

  function renderNotesView(root, type) {
    const isSales = type === "sales";
    const title = isSales ? "Sales Team note" : "Production Team note";
    const subtitle = isSales
      ? "Follow-ups, customer requests, and shipment coordination notes stored offline."
      : "Shop-floor handovers, aging escalations, and QA reminders stored offline.";

    const allNotes = getNoteCollection(type);
    const { search, priority, status } = state.noteFilters;
    const q = search.trim().toLowerCase();

    const filtered = allNotes
      .filter((n) => {
        if (priority !== "all" && n.priority !== priority) return false;
        if (status === "open" && n.resolved) return false;
        if (status === "resolved" && !n.resolved) return false;
        if (q) {
          const hay = `${n.title} ${n.body} ${n.author} ${n.refDoc}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

    root.innerHTML = `
      <div class="view-header">
        <div>
          <h1>${escapeHtml(title)}</h1>
          <p>${escapeHtml(subtitle)}</p>
        </div>
        <div class="view-actions">
          <button class="btn btn-sm" type="button" id="importNotesBtn">Import JSON</button>
          <button class="btn btn-sm" type="button" id="exportNotesBtn">Export JSON</button>
          <button class="btn btn-primary btn-sm" type="button" id="newNoteBtn">+ New Note</button>
        </div>
      </div>

      <div class="toolbar">
        <div class="search-wrap">
          ${ICONS.search}
          <input class="input" id="noteSearchInput" type="search" placeholder="Search notes, author, or reference doc..." value="${escapeHtml(search)}" />
        </div>
        <select class="select" id="notePriorityFilter" aria-label="Filter by Priority">
          <option value="all" ${priority === "all" ? "selected" : ""}>All Priorities</option>
          <option value="Urgent" ${priority === "Urgent" ? "selected" : ""}>Urgent</option>
          <option value="High" ${priority === "High" ? "selected" : ""}>High</option>
          <option value="Normal" ${priority === "Normal" ? "selected" : ""}>Normal</option>
        </select>
        <select class="select" id="noteStatusFilter" aria-label="Filter by Status">
          <option value="open" ${status === "open" ? "selected" : ""}>Active Notes</option>
          <option value="resolved" ${status === "resolved" ? "selected" : ""}>Resolved</option>
          <option value="all" ${status === "all" ? "selected" : ""}>All Notes</option>
        </select>
      </div>

      ${filtered.length ? `
        <div class="notes-grid">
          ${filtered.map((n) => {
            const pClass = n.priority === "Urgent" ? "pill-rose" : n.priority === "High" ? "pill-amber" : "pill-blue";
            return `
              <article class="note-card ${n.pinned ? "pinned" : ""} ${n.resolved ? "resolved" : ""}">
                <div class="note-card-top">
                  <div class="note-badges">
                    <span class="pill ${pClass}">${escapeHtml(n.priority || "Normal")}</span>
                    ${n.pinned ? `<span class="pill pill-slate">Pinned</span>` : ""}
                    ${n.resolved ? `<span class="pill pill-green">Resolved</span>` : ""}
                  </div>
                </div>
                <h3 class="note-title">${escapeHtml(n.title)}</h3>
                <p class="note-body">${escapeHtml(n.body)}</p>
                <div class="note-meta">
                  ${n.author ? `<span>PIC: <strong>${escapeHtml(n.author)}</strong></span>` : ""}
                  ${n.refDoc ? `<span class="doc-code">${escapeHtml(n.refDoc)}</span>` : ""}
                  <span>${escapeHtml(formatDateShort(n.createdAt))}</span>
                </div>
                <div class="note-actions">
                  <button class="btn btn-sm" type="button" data-action="pin" data-id="${escapeHtml(n.id)}">${n.pinned ? "Unpin" : "Pin"}</button>
                  <button class="btn btn-sm" type="button" data-action="resolve" data-id="${escapeHtml(n.id)}">${n.resolved ? "Reopen" : "Resolve"}</button>
                  <button class="btn btn-sm" type="button" data-action="edit" data-id="${escapeHtml(n.id)}">Edit</button>
                  <button class="btn btn-danger btn-sm" type="button" data-action="delete" data-id="${escapeHtml(n.id)}">Delete</button>
                </div>
              </article>
            `;
          }).join("")}
        </div>
      ` : `
        <div class="empty-state">
          <h3>No notes found</h3>
          <p>Click <strong>+ New Note</strong> to add an offline note for your team.</p>
        </div>
      `}
    `;

    $("newNoteBtn").addEventListener("click", () => openNoteModal(type, null));
    $("exportNotesBtn").addEventListener("click", () => {
      const filename = isSales ? "sales-team-notes.json" : "production-team-notes.json";
      downloadFile(filename, JSON.stringify(allNotes, null, 2), "application/json");
      showToast("Exported " + filename);
    });
    $("importNotesBtn").addEventListener("click", () => triggerImport(isSales ? "salesNotes" : "productionNotes"));

    $("noteSearchInput").addEventListener("input", (e) => {
      state.noteFilters.search = e.target.value;
      renderNotesView(root, type);
      const inp = $("noteSearchInput");
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    });
    $("notePriorityFilter").addEventListener("change", (e) => {
      state.noteFilters.priority = e.target.value;
      renderNotesView(root, type);
    });
    $("noteStatusFilter").addEventListener("change", (e) => {
      state.noteFilters.status = e.target.value;
      renderNotesView(root, type);
    });

    root.querySelectorAll("[data-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.id;
        const action = btn.dataset.action;
        const list = getNoteCollection(type);
        const idx = list.findIndex((n) => n.id === id);
        if (idx === -1) return;

        if (action === "pin") {
          list[idx].pinned = !list[idx].pinned;
          saveNoteCollection(type);
          renderNotesView(root, type);
        } else if (action === "resolve") {
          list[idx].resolved = !list[idx].resolved;
          saveNoteCollection(type);
          renderNotesView(root, type);
          showToast(list[idx].resolved ? "Marked note as resolved" : "Note reopened");
        } else if (action === "edit") {
          openNoteModal(type, list[idx]);
        } else if (action === "delete") {
          if (confirm("Delete this note?")) {
            list.splice(idx, 1);
            saveNoteCollection(type);
            renderNotesView(root, type);
            showToast("Note deleted");
          }
        }
      });
    });
  }

  // Note Modal
  function openNoteModal(type, note) {
    state.editingNoteType = type;
    state.editingNote = note;
    $("noteModalTitle").textContent = note
      ? (type === "sales" ? "Edit Sales Team Note" : "Edit Production Team Note")
      : (type === "sales" ? "New Sales Team Note" : "New Production Team Note");

    $("noteTitleInput").value = note?.title || "";
    $("noteAuthorInput").value = note?.author || "";
    $("notePriorityInput").value = note?.priority || "Normal";
    $("noteRefDocInput").value = note?.refDoc || "";
    $("noteBodyInput").value = note?.body || "";

    $("noteModalBackdrop").classList.add("open");
    setTimeout(() => $("noteTitleInput").focus(), 40);
  }

  function closeNoteModal() {
    $("noteModalBackdrop").classList.remove("open");
    state.editingNote = null;
  }

  // GitHub Modal
  function openGithubModal() {
    $("githubUrlInput").value = state.githubUrl;
    const connected = Boolean(state.githubUrl);
    const actions = $("githubConnectedActions");
    actions.style.display = connected ? "flex" : "none";
    if (connected) {
      $("openGithubExternal").href = state.githubUrl;
    }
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

  // Import Handler
  function triggerImport(target) {
    state.importTarget = target;
    const input = $("importFileInput");
    input.value = "";
    input.click();
  }

  function handleImportFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      const isJson = file.name.toLowerCase().endsWith(".json");
      try {
        if (state.importTarget === "orders") {
          const rows = isJson ? JSON.parse(text) : parseCsv(text);
          if (!Array.isArray(rows) || !rows.length) throw new Error("No rows found");
          state.orders = rows.map((r) => ({
            docNo: r.docNo || r["doc no"] || "",
            docDate: r.docDate || r["doc date"] || "",
            agent: r.agent || r["agent"] || "",
            debtor: r.debtor || r["debtor name"] || r.customer || "",
            item: r.item || r["item description"] || "",
            qty: Number(r.qty ?? r["qty"] ?? 0),
            remainingQty: Number(r.remainingQty ?? r["remaining qty"] ?? 0),
            unitPrice: Number(r.unitPrice ?? r["smallest unit price"] ?? 0)
          }));
          saveJson(STORAGE_KEYS.orders, state.orders);
          showToast(`Imported ${state.orders.length} customer order lines`);
        } else if (state.importTarget === "queue") {
          const rows = isJson ? JSON.parse(text) : parseCsv(text);
          if (!Array.isArray(rows) || !rows.length) throw new Error("No rows found");
          state.queue = rows.map((r) => ({
            aoNo: r.aoNo || r["ao no"] || "",
            apNo: r.apNo || r["ap no."] || r["ap no"] || "",
            process: r.process || r["process"] || "",
            description: r.description || r["description"] || "",
            status: r.status || r["status"] || "Idle",
            aoQty: Number(r.aoQty ?? r["ao qty"] ?? 0),
            qty: Number(r.qty ?? r["qty"] ?? 0),
            createdTime: r.createdTime || r["created time"] || "",
            apUser: r.apUser || r["ap user"] || "",
            pendingDays: Number(r.pendingDays ?? r["pending days"] ?? 0)
          }));
          saveJson(STORAGE_KEYS.queue, state.queue);
          showToast(`Imported ${state.queue.length} production queue items`);
        } else if (state.importTarget === "salesNotes" || state.importTarget === "productionNotes") {
          const notes = JSON.parse(text);
          if (!Array.isArray(notes)) throw new Error("Expected JSON array");
          if (state.importTarget === "salesNotes") {
            state.salesNotes = notes;
            saveNoteCollection("sales");
          } else {
            state.productionNotes = notes;
            saveNoteCollection("production");
          }
          showToast(`Imported ${notes.length} team notes`);
        }
        updateSidebarBadges();
        render();
      } catch (err) {
        showToast("Import failed: " + err.message);
      }
    };
    reader.readAsText(file);
  }

  function render() {
    const root = $("pageContent");
    if (state.view === "dashboard") renderDashboard(root);
    else if (state.view === "customer-orders") renderCustomerOrders(root);
    else if (state.view === "production-queue") renderProductionQueue(root);
    else if (state.view === "sales-notes") renderNotesView(root, "sales");
    else if (state.view === "production-notes") renderNotesView(root, "production");
  }

  // Event Binding
  function init() {
    $("brandHomeBtn").addEventListener("click", () => navigate("dashboard"));
    document.querySelectorAll("#sidebarNav .nav-item").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.dataset.view));
    });

    $("mobileMenuBtn").addEventListener("click", () => {
      $("sidebar").classList.toggle("open");
      $("sidebarOverlay").classList.toggle("open");
    });
    $("sidebarOverlay").addEventListener("click", closeMobileSidebar);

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
      updateSidebarBadges();
      closeGithubModal();
      showToast(url ? "GitHub repository link saved" : "GitHub link cleared");
    });

    $("unlinkGithubBtn").addEventListener("click", () => {
      state.githubUrl = "";
      localStorage.removeItem(STORAGE_KEYS.githubUrl);
      updateSidebarBadges();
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

    $("closeNoteModalBtn").addEventListener("click", closeNoteModal);
    $("cancelNoteBtn").addEventListener("click", closeNoteModal);
    $("noteModalBackdrop").addEventListener("click", (e) => {
      if (e.target === $("noteModalBackdrop")) closeNoteModal();
    });

    $("noteForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const list = getNoteCollection(state.editingNoteType);
      const payload = {
        title: $("noteTitleInput").value.trim(),
        author: $("noteAuthorInput").value.trim(),
        priority: $("notePriorityInput").value,
        refDoc: $("noteRefDocInput").value.trim(),
        body: $("noteBodyInput").value.trim()
      };
      if (state.editingNote) {
        Object.assign(state.editingNote, payload);
        showToast("Note updated");
      } else {
        list.unshift({
          id: "note-" + Date.now(),
          ...payload,
          createdAt: new Date().toISOString(),
          pinned: false,
          resolved: false
        });
        showToast("Note saved offline");
      }
      saveNoteCollection(state.editingNoteType);
      closeNoteModal();
      render();
    });

    $("importFileInput").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (file) handleImportFile(file);
    });

    updateSidebarBadges();
    updateBreadcrumb();
    render();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
