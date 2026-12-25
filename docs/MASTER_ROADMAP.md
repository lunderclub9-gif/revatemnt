# REVÊTEMENT ERP — Master Implementation Roadmap

This roadmap tracks controlled, additive implementation phases preserving 100% of existing working data, authentication, synchronization, Windows packaging, and Android compatibility.

## Migration & Rollback Strategy
- All SQLite schema changes in `server/db.ts` are strictly **additive** (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN` via idempotent `ensureColumn`).
- No destructive `DROP TABLE`, `DELETE`, or data reinterpretation migrations.
- Before upgrading production databases, run an online backup (`POST /api/admin/backups`), verify integrity (`POST /api/admin/backups/:fileName/verify`), and retain the generated `pre_restore` snapshot before any rollback.

## Phases

| Phase | Scope | Status | Verification Gate |
| --- | --- | --- | --- |
| **Phase 0** | Complete repository audit, `MASTER_AUDIT.md`, `MASTER_ROADMAP.md`, `FEATURE_MATRIX.md` | **DONE** | Baseline `npm test` (89/89) + `bun audit` + source scan |
| **Phase 1** | Security & data integrity: CSV formula injection fix, financial hard-delete guards, invoice cancel/reversal workflow, enriched audit trail (`prev/new/session/company`), `GET /api/auth/permissions` | **IN PROGRESS (Core Done This Cycle)** | `server/tests/enterprise-accounting-tax.test.ts` + existing security suites |
| **Phase 1B** | Optional TOTP 2FA, AES-256-GCM encrypted backup export, backup retention policy UI, automated restore test action | Planned | Dedicated unit + restore integration tests |
| **Phase 2** | Offline-first hardening: already implemented v2 protocol (`server/routes/sync.ts`, `src/services/offlineStore.ts`, `SyncCenterModal.tsx`, Android `LocalSnapshotStore.kt` & `OfflineOutbox.kt`); extend to commercial drafts & offline read cache for accounting/tax | Existing (A/B) | `server/tests/offline-sync.test.ts` + `src/domain/sync.test.ts` |
| **Phase 3** | General double-entry accounting (Algerian SCF): Chart of accounts (Classes 1–7), journal entries (`VE`/`AC`/`BQ`/`CA`/`OD`), balanced validation, period closing, reversals, Trial Balance, General Ledger, Income Statement, Balance Sheet | **IN PROGRESS (Core Done This Cycle)** | `src/domain/accounting.test.ts` + API tests |
| **Phase 4** | Algerian Fiscal & Tax Engine: centralized versioned `tax_rules` (TVA, IFU, IBS, IRG, Timbre, CNAS), `company_settings` fiscal profile (`tax_regime`, NIF, NIS, RC, AI), real-data G50 preparation, declaration workflow (`ESTIMATED → PREPARED → REVIEWED → SUBMITTED → PAID`) — marked requiring accountant validation | **IN PROGRESS (Core Done This Cycle)** | `src/domain/algerianTax.test.ts` + API tests |
| **Phase 5** | Treasury, Banking & Payroll: bank statement CSV/Excel import, cheque register & uncollected cheques, bank reconciliation, loan schedules, budget vs. actual, configurable payroll (CNAS/CASNOS/IRG) with accounting entry posting | Planned | Unit + integration tests + accountant review |
| **Phase 6** | Economic & Strategic Management (`Pilotage Économique`): working capital, break-even, customer/project profitability, cashflow forecasts (clearly labeled as projections) | Planned | Formula tests + real-data verification |
| **Phase 7** | Commercial & Procurement: leads/opportunities, sales orders, delivery notes, credit notes, supplier quotation comparison, multi-warehouse transfers, barcode/QR inventory | Planned | End-to-end commercial/stock integration tests |
| **Phase 8** | Industrial Operations & Optional Manufacturing: Gantt timeline, coating thickness/batch tracking, before/after photos, optional BOM & work orders | Planned | Workflow + RBAC tests |
| **Phase 9** | Legal/Administrative (RC/NIF/NIS, tenders, mail log, guarantees), HSE (incidents, PPE, risk assessments), Fleet (fuel, depreciation) | Planned | Module tests + expiry reminder checks |
| **Phase 10** | Multi-company SQLite isolation (`company_id` enforced server-side on every query & sync endpoint) + non-blocking perpetual licensing model | Planned | Cross-company isolation penetration tests |
| **Phase 11** | Unified 8-group enterprise navigation IA, unified PDF/Excel/CSV reporting, customer & supplier portals | Planned | Web + responsive browser verification + Android parity |
| **Phase 12** | Full regression, performance profiling (4 GB RAM target), CI Windows `.exe` & Android `.apk` builds, signed release handover | Planned | All CI workflows green |
