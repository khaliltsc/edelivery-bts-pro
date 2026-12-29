# API Reference — eDelivery BTS Pro (v16.0)

Base URL: `http://<host>:3000`

All authenticated state-changing endpoints (`POST`, `PUT`, `PATCH`, `DELETE`) using cookie authentication require the `X-CSRF-Token` header returned by `/api/v1/auth/login` or `/api/v1/auth/me`. Alternatively, API clients may pass `Authorization: Bearer <token>`.

## Health Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/healthz` | None | Liveness probe (`200 OK`) |
| `GET` | `/readyz` | None | Readiness probe verifying database connectivity (`SELECT 1`) |

## Authentication

| Method | Path | Auth | Body / Notes |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | None (rate-limited) | `{ username, password }` → Sets `HttpOnly; SameSite=Strict` cookie + returns `{ csrfToken, expiresAt, user }`. |
| `POST` | `/api/v1/auth/logout` | Optional | Revokes server session and clears cookie. |
| `GET` | `/api/v1/auth/me` | Required | Returns authoritative `{ user, csrfToken, expiresAt, stations }`. |
| `POST` | `/api/v1/auth/change-password` | Required + CSRF | `{ currentPassword, newPassword }` → Updates hash, revokes prior sessions, rotates token. |

## Operations & Dashboard

| Method | Path | Permission | Description |
|---|---|---|---|
| `GET` | `/api/v1/dashboard` | `dashboard:read` | Query params: `stationId`, `date` (`YYYY-MM-DD` or `ALL`), `search`, `status`, `associateId`, `sortBy`, `sortDir`, `page`, `pageSize`. Returns KPIs, paginated parcels, pending associate summary, DA clearance summary, 14-day trends, station breakdown, available dates. |
| `POST` | `/api/v1/shipments/upload` | `mpd:upload` | `{ stationId, fileName, records? | csvText? | xlsxBase64? }` → Transactional bulk ingest, duplicate skip, and auto-archive check. |
| `PATCH` | `/api/v1/shipments/:id/status` | `shipment:write` | `{ status, notes }` → Updates status (`Pending`, `BTS Done`, `Fallback Resolved`, `Exception`, `Returned`). |
| `GET` | `/api/v1/uploads` | `mpd:upload` | Lists MPD upload batch history. |
| `POST` | `/api/v1/scans/sync` | `scan:write` | `{ stationId, scans: [{ idempotencyKey, code, isFallback, offlineTime }] }` → Returns `{ updated, unmatched, skippedDuplicate, acknowledgedIds, results }`. |
| `GET` | `/api/v1/scans/recent` | `dashboard:read` | Recent scan event log (`?stationId=&limit=`). |

## Reports & Exports

| Method | Path | Permission | Description |
|---|---|---|---|
| `GET` | `/api/v1/reports/eod` | `report:read` | Generates formatted EOD text summary + KPI/associate breakdown. |
| `GET` | `/api/v1/reports/export` | `report:export` | `?format=xlsx\|csv&stationId=&date=&status=&search=` → Streams formula-safe multi-sheet `.xlsx` or `.csv`. |

## Archives, Photo Proofs & Administration

| Method | Path | Permission | Description |
|---|---|---|---|
| `GET` | `/api/v1/archives` | `archive:run` | Lists archive batches. |
| `POST` | `/api/v1/archives/run` | `archive:run` | `{ stationId }` → Archives oldest completed shipments exceeding station threshold (or up to 5,000 manual). |
| `POST` | `/api/v1/archives/:id/restore` | `archive:restore` | Restores archived batch rows to active status (`MasterAdmin`/`SuperAdmin`). |
| `GET` | `/api/v1/photos` | `photo:read` | Lists uploaded photo proof metadata. |
| `POST` | `/api/v1/photos` | `photo:upload` | `{ stationId, trackingId, sellerName?, amount?, address?, remarks?, fileName?, imageBase64 }` (magic-byte validated JPEG/PNG/WebP). |
| `GET` | `/api/v1/photos/:id/file` | `photo:read` | Streams authenticated image proof file (`nosniff`, station-scoped). |
| `GET` | `/api/v1/stations` | `station:read` | Lists accessible stations. |
| `POST` | `/api/v1/stations` | `station:create` | Registers a new station (`MasterAdmin`/`SuperAdmin`). |
| `PATCH` | `/api/v1/stations/:id` | `station:update` | Updates station metadata, active status, or archive threshold. |
| `GET` | `/api/v1/users` | `user:read` | Lists users (station-scoped for station admins). |
| `POST` | `/api/v1/users` | `user:create` | Creates user with strict role-hierarchy check. |
| `PATCH` | `/api/v1/users/:id` | `user:update` | Updates profile/role/active state or resets password (revokes sessions on disable/reset). |
| `GET` | `/api/v1/audit-logs` | `audit:read` | Queries immutable audit trail (`?severity=&action=&stationId=&limit=&offset=`). |
| `GET` | `/api/v1/settings` | `MasterAdmin`/`SuperAdmin` | Reads system configuration settings. |

## Legacy Google Apps Script RPC Adapter

`POST /api/gas` accepts `{ action, token?, ...payload }` for backward compatibility with legacy clients:
- `login`
- `getDashboardData`
- `syncOfflineScans`
- `uploadMPD`
- `archiveOldData`
- `addUser`
- `registerStation`
- `uploadDAPhoto`
