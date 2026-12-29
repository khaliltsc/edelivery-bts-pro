# Phase 1: Baseline Repository Audit Report

**Repository:** `khaliltsc/edelivery-bts-pro`  
**Audit Date:** 2026-12-29  
**Baseline Commit:** `88ebe6afd97114a9383087f094a901994e3fdf02`  
**Preserved Snapshot:** [legacy/index.html](../legacy/index.html)

## 1. Repository Inventory

| Item | Baseline State |
|---|---|
| Total tracked files | `1` (`index.html`, 1,265 lines, 52,168 bytes) |
| Backend source code | **Missing** (calls external Google Apps Script Web App URL) |
| Database / schema / migrations | **Missing** (relied on external Google Sheets) |
| Package manifest / build config | **Missing** |
| Automated tests (unit/integration/E2E) | **Missing** |
| CI/CD & deployment configs | **Missing** |
| Documentation (`README`, API, ops) | **Missing** |

### Git History Domain Recovery
Inspecting prior commit `d985bc832d856653bcf6249e059101907922cc9d~1` identified the full domain workflow originally envisioned for eDelivery BTS Pro:
- Multi-station Back-to-Station (BTS) parcel verification operations (e.g., `STXA-PANDESARA` / `STN_20261209_224824`).
- 6-tier Role-Based Access Control: `MasterAdmin`, `SuperAdmin`, `Admin`, `SubAdmin`, `Scanner`, `DA`.
- MPD (Manifest Pickup Data) bulk uploads (`.xlsx`, `.xls`, `.csv`, `.json`) with duplicate skipping and `>10,000` row archival.
- Instant barcode scanning (keyboard-wedge scanner, fallback resolution, duplicate cooldown, offline scan queue sync).
- Calendar date picker with data-available indicators, Today, and All Dates modes.
- Carry-forward pending parcel tracking from previous dates.
- Associate (DA)-wise BTS & EOD Gate-Pass Clearance report and supervisor-wise EOD summaries (copy & WhatsApp share).
- DA photo proof uploads for exceptions/fallbacks and photo log gallery.
- Excel (`.xlsx`) and CSV exports.
- Legacy RPC actions: `login`, `getDashboardData`, `syncOfflineScans`, `uploadMPD`, `archiveOldData`, `addUser`, `registerStation`, `uploadDAPhoto`.

## 2. Baseline Findings Register

Per the strict bug reporting policy, every baseline finding is documented below with severity, evidence, reproduction, and remediation plan.

| ID | Module | Severity | Description | Evidence | Reproduction | Remediation Plan (New System) |
|---|---|---|---|---|---|---|
| BASE-001 | Frontend / Rendering | **Critical** | Stored/Reflected DOM XSS via 11 unescaped `innerHTML` sinks interpolating `trackingId`, `associateName`, `associateId`, `sellerName`, `btsStatus`, `station.name`, `station.id`, `title`, and `message`. | `index.html`: lines 665, 714, 722, 731, 742, 1126, 1186, 1188, 1203, 1207, 1230. | Upload MPD row with `sellerName: "<img src=x onerror=alert(1)>"` or return XSS payload from API error message; render dashboard or popup. | Replace all dynamic `innerHTML` with safe DOM creation (`textContent` / `createElement` / helper builders) and enforce strict CSP (`script-src 'self'`). |
| BASE-002 | Backend / Repo | **Critical** | Complete absence of backend source code, database layer, server-side auth, and RBAC inside the repository. Relies on opaque hardcoded Google Apps Script URL. | `index.html`: line 430 (`WEB_APP_URL`). | Inspect repo root: only `index.html` exists. | Implement full Node.js 22 backend, `node:sqlite` normalized relational DB (+ PostgreSQL 16 schema), server-side auth, RBAC, and legacy `POST /api/gas` compatibility adapter. |
| BASE-003 | Auth / Session | **High** | Auth token stored in `localStorage`, sent inside JSON body instead of `HttpOnly` cookie / `Authorization` header, and logout never revokes server session or clears cached data / offline queue. | `index.html`: lines 438, 484, 527, 533–540. | Login, inspect `localStorage.getItem('ed_auth_token')`, click Logout, observe `allParcels` and offline queue remain in memory/storage. | Use opaque CSPRNG session tokens stored hashed in DB, `HttpOnly; SameSite=Strict` cookies (+ Bearer support), CSRF token enforcement, server-side revocation, and full client state wipe on logout. |
| BASE-004 | Export / CSV-XLSX | **High** | CSV formula injection vulnerability: quoted export fields do not neutralize leading `=`, `+`, `-`, `@`, `\t`, `\r`. Excel export also writes raw strings. | `index.html`: lines 1012–1055. | Set `sellerName` to `=CMD|' /C calc'!A0`, export CSV/Excel, open in spreadsheet app. | Neutralize spreadsheet formula prefixes server-side and client-side during CSV and XLSX generation. |
| BASE-005 | Scanner / Sync | **High** | Race condition and silent data loss risk in offline scan queue flush: `queue.slice(batch.length)` drops concurrent or re-ordered items and lacks idempotency keys. | `index.html`: lines 859–865, 889–903. | Trigger offline scan while an async flush request is in flight; observe mismatched array slicing on completion. | Assign UUID idempotency keys per scan event, remove only explicitly acknowledged IDs from the queue, and enforce `UNIQUE(idempotency_key)` on the backend. |
| BASE-006 | Frontend / Supply Chain | **Medium** | External SheetJS CDN script loaded without Subresource Integrity (`integrity`) or `crossorigin`, failing completely offline and risking supply-chain tampering. | `index.html`: line 7. | Block external CDN or serve offline; XLSX export degrades silently. | Remove external CDN dependency entirely; implement zero-dependency spec-compliant OOXML `.xlsx` writer and reader using `node:zlib` on the backend. |
| BASE-007 | Frontend / Forms | **Medium** | Admin user creation password field uses `type="text"`, exposing plaintext passwords over shoulder/screen-share. | `index.html`: line 398 (`#nuPassword`). | Open Admin modal -> Add User -> type password. | Use `type="password"` with optional visibility toggle and strong password validation policy. |
| BASE-008 | Frontend / Data Import | **Medium** | Naive `split(",")` CSV parser breaks on quoted commas, escaped quotes, and does not support `.xlsx` upload despite historical support. | `index.html`: lines 926, 933. | Upload CSV with `"Sharma, Rahul"` seller name; columns shift and corrupt `amount`. | Implement RFC 4180 CSV parser and OOXML `.xlsx` parser on the backend with strict row validation and preview/summary feedback. |
| BASE-009 | Frontend / UX | **Medium** | Silent truncation of shipment records above 200 rows with no pagination, sorting, or truncation notice. | `index.html`: line 1201 (`filtered.slice(0, 200)`). | Load >200 shipments; rows beyond 200 vanish silently. | Implement server-side filtering, sorting, and pagination with total counts and page controls. |
| BASE-010 | Frontend / Security | **Medium** | Client-side role checks trust mutable `localStorage.getItem('ed_auth_user')`, and 23 inline `onclick=` handlers block strict CSP. | `index.html`: lines 441, 469–479; inline handlers lines 219–424. | Modify `ed_auth_user` in DevTools to `MasterAdmin`; UI unlocks admin controls (server must enforce real auth). | Enforce all authorization on backend APIs, fetch authoritative user profile from `/api/v1/auth/me`, remove all inline event handlers. |
| BASE-011 | Frontend / Config | **Low** | Hardcoded default station ID `STN_20261209_224824` (`STXA-PANDESARA`), empty catch blocks swallowing errors, and mixed English/Hinglish validation strings. | `index.html`: lines 246, 443, 567, 590, 773, 781, 794, 800, 805, 958, 997, 1008. | Inspect UI code and trigger missing field validation. | Load stations dynamically from DB, log/surface errors cleanly, standardize clear English enterprise copy. |

## 3. Environment Constraints Verified

- **Node.js:** `v22.23.5` (built-in `node:sqlite`, `node:http`, `node:crypto`, `node:zlib`, `node:test`).
- **Python:** `3.12.16` with `playwright` module present.
- **CPU / RAM / Disk:** 4 cores, 16 GB RAM, 85 GB free disk.
- **Open file limit (`ulimit -n`):** `1024` (important constraint documented for 5,000 / 10,000 concurrent connection load tests).
- **Network:** Outbound npm registry (`registry.npmjs.org`) is unreachable (`EAI_AGAIN`) in this sandboxed environment; therefore a **zero-dependency pure Node.js 22 architecture** ensures 100% reproducible execution, zero supply-chain CVEs, and immediate verification.
