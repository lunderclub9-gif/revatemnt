# REVÊTEMENT ERP — Development Progress Log (Target v1.3.0)

> Release policy: **Do NOT tag or publish `1.3.0`** until all required server, web, Windows (`.exe`), and Android (`.apk`) verification gates pass.

## Environment Reality Check (2026-12-25)
- **Git**: No `.git` metadata directory exists in this sandbox (`fatal: not a git repository`). No fake commits or PR links are generated; all changes must be transferred and committed to a feature branch on `https://github.com/lunderclub9-gif/revatemnt` outside this container.
- **Available tools**: `node`, `npm`, `npx`, `tsx` (verified working).
- **Unavailable tools**: `java`/`javac`/`gradle`/Android SDK and `rustc`/`cargo`/NSIS (native `.apk` and `.exe` compilation require CI or local SDK workstations).
- **Baseline before v1.3.0 batches**: `npm test` **110/110 passed across 16 suites**, `tsc --noEmit` green, production build green, live SQLite database clean/uninitialized.

## Batch Log

### Batch 1 — Technical Audit & Documentation Baseline
- **Status**: `DONE_VERIFIED`
- **Deliverables**: Updated `docs/MASTER_AUDIT.md`, `docs/FEATURE_MATRIX.md`, `docs/MASTER_ROADMAP.md`; created `docs/INTEGRATION_MAP.md`, `docs/MOBILE_FEATURE_MATRIX.md`, `docs/DEVELOPMENT_PROGRESS.md`.
- **Key audit discoveries**:
  1. `POST /api/stock/purchase-orders/:id/receive` did not snapshot `unit_cost_minor`, create the linked supplier `expense`, or update `projects.actual_cost_minor`.
  2. `POST /api/stock/movements` (`OUT`) did not recalculate `projects.actual_cost_minor` and lacked `TRANSFER` between warehouses.
  3. No `supplier_payments` table/endpoints existed for supplier payables or partial supplier settlements.
  4. `POST /api/finance/payments` lacked `Idempotency-Key` header protection and active `company_id` checks.
  5. No HR attendance tracking, payroll calculation/payment tables, or 5-sheet Payroll XLSX export existed.
  6. Android `FinanceScreen` had `recordPayment()` in `ErpApi.kt` without a UI modal, and lacked invoice/quote creation and supplier payment helpers.

### Batch 2 — ERP Integration (Procurement, Inventory, Finance, Supplier Payables & Project Costs)
- **Status**: `DONE_VERIFIED`
- **Deliverables**:
  - Strictly additive SQLite migrations in `server/db.ts` (`supplier_payments`, `stock_transfers`, `employee_attendance`, `payroll_runs`, `payroll_items`, `payroll_payments`, plus 10 additive columns and 7 indexes) and `recalculateProjectActualCost()`.
  - `server/routes/operations.ts`: `Idempotency-Key` + `company_id` enforcement on `POST /api/finance/payments`; `GET /api/finance/supplier-balances` and `POST /api/finance/supplier-payments` (atomic bank deduction + expense/PO settlement); `GET/POST /api/stock/transfers`; `POST /api/stock/movements` (`OUT` updates project actual cost); `POST /api/stock/purchase-orders/:id/receive` (snapshots `unit_cost_minor`, creates linked `APPROVED` supplier expense, syncs `projects.actual_cost_minor`); `POST /api/approvals/:id/decide` syncs project cost on linked expense approval/rejection; HR `baseSalaryMinor`/`hourlyRateMinor` exposure.

### Batch 3 — HR Attendance, Payroll Engine & 5-Sheet XLSX Workbook
- **Status**: `DONE_VERIFIED`
- **Deliverables**:
  - `src/domain/payroll.ts`: pure integer-centime engine with zero invented Algerian statutory rates (`REQUIRES_PROFESSIONAL_VALIDATION`).
  - `server/routes/payroll.ts` (mounted in `server.ts`): `GET/POST /api/hr/attendance`, `GET/POST /api/hr/payroll/runs`, idempotent `POST /api/hr/payroll/items/:id/pay` (deducts bank, creates `SALAIRE` `PAID` expense), and `GET /api/hr/payroll/export/xlsx` (5 exact French sheets: `Résumé`, `Personnel`, `Détail des salaires`, `Paiements`, `Historique` with dynamic Excel formulas, DZD format, autofilters, frozen headers, landscape print setup, and formula-injection sanitization).
  - `src/components/modules/PayrollTab.tsx` + French tab bar (`Collaborateurs & Congés` / `Présences & Paie`) in `src/components/modules/HrModule.tsx`.

### Batch 4 — Android Native Mobile ERP Expansion
- **Status**: `IMPLEMENTED_NOT_VERIFIED` *(source updated; APK compilation requires JDK/Gradle/Android SDK in CI)*
- **Deliverables**:
  - `ErpModels.kt`: added `SupplierBalanceDto`, `AttendanceDto`, `PayrollItemDto`, `PayrollRunDto`.
  - `ErpApi.kt`: added `createInvoiceOrQuote()`, `cancelInvoice()`, `fetchSupplierBalances()`, `recordSupplierPayment()`, `fetchPayrollRuns()`, `recordAttendance()`, `recordPayrollPayment()`.
  - `ModulesResourcesScreens.kt` (`FinanceScreen`): added `Encaisser` payment modal, `Devis / Facture` creation modal, and controlled `Annuler` modal with mandatory reason.

### Batch 5 — Automated Verification, Build & Browser Check
- **Status**: `DONE_VERIFIED`
- **Tests added**: `src/domain/payroll.test.ts` (5 unit tests) + `server/tests/erp-integration-payroll.test.ts` (4 end-to-end integration tests including ExcelJS parsing of all 5 payroll sheets).
- **Exact results**: `npm test` -> **119 passed, 0 failed, 0 cancelled, 18 suites** (`9.73s`); `npm run build` (`vite build` + `esbuild`) -> **SUCCESS**; `npm run lint` (`tsc --noEmit`) -> **SUCCESS**.
- **Release status**: `1.3.0` is **NOT tagged or published**. Windows `.exe`, Android `.apk`, and Git PR require external SDK/CI/repository access.

### Batch 6 — Global Scrolling, Dark Theme Consistency, Zero Demo Data Guard & Android Phase 4 UI
- **Status**: `DONE_VERIFIED` *(Web/Server verified: 119/119 tests, build, lint, and Playwright desktop/mobile checks green with 0 errors/warnings; Android APK compilation requires JDK/Gradle/Android SDK in CI)*
- **Global Scrolling & Dark Theme (Section 15)**:
  - `src/index.css`: aligned `:root` fallback tokens with `#08070B` Noir Impérial dark palette (eliminating pre-hydration white flash while preserving `@media print`), added cross-browser `scrollbar-width: thin` and `scrollbar-color`, widened WebKit scrollbars to `10px` with burgundy hover thumb and transparent corner.
  - `src/App.tsx`: made desktop `<aside>` `lg:sticky lg:top-[76px] lg:h-[calc(100vh-76px)]` with `overscroll-contain` so navigation remains reachable while the main window scrolls smoothly.
  - `src/components/modules/DocumentsModule.tsx` & `src/components/EntityDocumentsDrawer.tsx`: replaced hardcoded `bg-white` on PDF preview `<iframe />` with `bg-[#120d15]`.
  - Confirmed Android `themes.xml`/`colors.xml` already use dark `#07060A` `windowBackground` / `statusBarColor` and `#0E0B13` `navigationBarColor`.
- **Zero Fake/Demo Data Audit (Section 16)**:
  - Verified `server/db.ts` `seedIfEmpty()` inserts only a blank `company_settings` row and `seedUpgradeDefaults()` inserts only neutral monitoring rules, empty SCF chart of accounts, and versioned tax rules (`REQUIRES_PROFESSIONAL_VALIDATION`). Zero fake business records exist at startup.
  - Added `NODE_ENV === 'production'` safety refusal guard to `server/scripts/reset-demo-workspace.ts` (requires explicit `ALLOW_PRODUCTION_RESET=YES`).
- **Android Phase 4 UI (`ModulesResourcesScreens.kt`)**:
  - `FinanceScreen`: added `Fournisseurs` (`SUPPLIERS`) tab showing `fetchSupplierBalances()` + **`Régler`** modal calling `recordSupplierPayment()`.
  - `HrScreen`: added **`Pointage`** action modal (`recordAttendance()`) on employee cards and **`Paie`** (`PAYROLL`) tab showing `fetchPayrollRuns()` + **`Verser`** modal calling `recordPayrollPayment()` with the `REQUIRES_PROFESSIONAL_VALIDATION` notice.

### Batch 7 — Cash Ledger, Bank Reconciliation, Payroll XLSX Totals, Android PO/Transfer/PDF & 10-Scenario Test
- **Status**: `DONE_VERIFIED` *(Web/Server verified: 126/126 tests across 19 suites, build, lint, and Playwright check green; native APK/EXE builds and Git PR require external SDK/CI/repo access)*
- **Priority 1 — Financial Management & Reconciliation**:
  - `server/db.ts`: strictly additive `bank_reconciliations` and `bank_reconciled_entries` tables + index.
  - `server/routes/operations.ts`: added `GET /api/finance/cash-ledger`, `GET /api/finance/reconciliations`, `POST /api/finance/reconciliations`, and `POST /api/finance/reconciliations/toggle-entry` with company isolation, integer-centime math, and audit trail.
  - `src/components/modules/SupplierPayablesTab.tsx`, `src/components/modules/ReconciliationTab.tsx`, `src/components/modules/FinanceModule.tsx`: exposed **`Fournisseurs`** and **`Rapprochement & Flux`** tabs with CSV export, entry matching, and reconciliation snapshot history.
- **Priority 2 & 3 — Tax & Payroll XLSX**:
  - Verified `server/routes/tax.ts` & `src/domain/algerianTax.ts` keep configurable versioned rules marked `REQUIRES_PROFESSIONAL_VALIDATION` without inventing legal rates.
  - `server/routes/payroll.ts`: added repeating print headers (`printTitlesRow: '1:1'`) on all 5 sheets plus dynamic `TOTAL` formula rows (`=SUM(...)`) on `Détail des salaires` and `Paiements`.
- **Priority 4 — Android Business Operations**:
  - Added `createPurchaseOrder()` and `createStockTransfer()` in `ErpApi.kt` and wired native **`Commande`** and **`Transfert`** modals in `StockScreen`.
  - Created lightweight offline `PdfDocumentExporter.kt` (`android.graphics.pdf.PdfDocument` + `FileProvider` `pdfs/`) and wired a **`PDF`** share button on invoice/quote cards in `FinanceScreen`.
- **Priority 5 — 10-Scenario End-to-End Integration Test**:
  - Added `server/tests/full-business-scenario.test.ts` (registered in `package.json`), updated `Paiements` sheet row-count check in `server/tests/erp-integration-payroll.test.ts`.
  - Exact results: `npm test` -> **126 passed, 0 failed, 19 suites**; `npm run build` -> **SUCCESS**; `npm run lint` (`tsc --noEmit`) -> **SUCCESS**.
  - Release `1.3.0` is **NOT tagged or published**.



