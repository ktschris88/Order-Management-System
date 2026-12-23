# Order Management System (Offline App)

A responsive, zero-dependency, offline-first dashboard for managing customer orders, production queue aging, and team notes.

## Features

- **100% Offline Ready**: Works by double-clicking `index.html` with no internet connection or build tools required. All edits, notes, and GitHub link settings are saved locally in `localStorage`.
- **Responsive Sidebar & Dashboard**:
  - Top left: **Order Management System** branding + icon (returns to dashboard home).
  - Middle left navigation:
    - Customer Order Report
    - Production Queue & Aging Report
    - Sales Team note
    - Production Team note
  - Middle of the page: Large icon selection cards for all 4 modules.
  - Mobile/tablet friendly collapsible sidebar drawer.
- **Customer Order Report**: Preloaded snapshot from `OutstandingSO.xls` with search, agent/status filters, sorting, KPI totals, CSV/JSON import & export, and print support.
- **Production Queue & Aging Report**: Preloaded snapshot from `AssemblyProcess.xls` with interactive aging distribution bars (`0–90`, `91–120`, `121–180`, `>180` days), search, process/status filters, sorting, CSV/JSON import & export, and print support.
- **Team Notes** (`Sales Team note` & `Production Team note`): Create, edit, pin, resolve, delete, filter, and export/import JSON backups.
- **Link to GitHub**: Click **Link to GitHub** in the sidebar bottom or topbar to save your repository URL and copy ready-to-run push commands.

## Open Offline

Simply double-click `index.html` in this folder to open the app in Chrome, Edge, Safari, or Firefox.

## Link & Push to GitHub

```bash
git remote add origin https://github.com/YOUR-USERNAME/order-management-system.git
git branch -M main
git push -u origin main
```

Once pushed, you can optionally enable **GitHub Pages** (`Settings → Pages → Deploy from branch: main`) for instant mobile/online access as well.
