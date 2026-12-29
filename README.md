# eDelivery BTS Pro Master (v16.0 Enterprise)

Production-grade multi-station Back-to-Station (BTS) parcel verification, barcode scanning, MPD manifest ingestion, reporting, photo proof management, and archival platform.

Built with a **zero-dependency Node.js 22 stack** (`node:http`, `node:sqlite`, `node:crypto`, `node:zlib`, `node:test`) and a modular, CSP-strict, XSS-safe vanilla ES6+ web application — requiring **no build step**, **no external CDN scripts**, and **zero third-party npm supply-chain dependencies**.

## Key Capabilities

- **Multi-Station Operations:** Centralized station directory with station-scoped data isolation and configurable archival thresholds (default `10,000` active rows).
- **6-Tier RBAC:** `MasterAdmin`, `SuperAdmin`, `Admin`, `SubAdmin`, `Scanner`, and `DA` with server-enforced privilege-escalation prevention.
- **Hardened Authentication:** `scrypt` password hashing (per-user 32-byte random salt, `timingSafeEqual`), opaque CSPRNG session tokens stored strictly as SHA-256 hashes in DB, `HttpOnly; SameSite=Strict` cookies, session-bound `X-CSRF-Token`, account lockout after repeated failed logins, and immediate revocation on logout/disable/password reset.
- **Instant Barcode Scanner:** Keyboard-wedge friendly scanning, fallback resolution toggle, duplicate cooldown, Web Audio feedback, and **UUID-idempotent offline sync queue** (removes only explicitly acknowledged scan IDs).
- **MPD Manifest Ingestion:** Transactional import of `.xlsx` (pure-Node OOXML reader), `.csv` (RFC 4180 parser), and `.json` manifests with automatic duplicate skipping and optional auto-archival above threshold.
- **Analytics & Exports:** Pure SVG interactive charts (status donut, 14-day trend bars, station comparison bars), EOD copy/WhatsApp summaries, DA gate-pass clearance report, and formula-injection-safe `.xlsx` (3-sheet workbook) & `.csv` exports.
- **Photo Proofs:** Magic-byte validated (`JPEG`, `PNG`, `WebP`) delivery/exception proof uploads with SHA-256 hashing, path-traversal-safe storage, and authenticated gallery preview.
- **Immutable Audit Trail:** Append-only `audit_logs` table protected by SQLite triggers blocking `UPDATE` and `DELETE`.
- **Legacy Apps Script Compatibility:** `POST /api/gas` adapter preserving legacy action names (`login`, `getDashboardData`, `syncOfflineScans`, `uploadMPD`, `archiveOldData`, `addUser`, `registerStation`, `uploadDAPhoto`) over the exact same secure service layer.

## Quick Start

```bash
# 1. Requires Node.js >= 22.5.0
node -v

# 2. Configure environment (optional for local dev)
cp .env.example .env

# 3. Run migrations and seed default station + bootstrap MasterAdmin
npm run db:migrate
BOOTSTRAP_ADMIN_PASSWORD='ChangeMe!2026' npm run db:seed

# 4. Start server
npm start
# App listens at http://localhost:3000
```

> If `BOOTSTRAP_ADMIN_PASSWORD` is omitted during development seeding, a one-time CSPRNG password is generated and printed once to stdout with `must_change_password = 1`. In `NODE_ENV=production`, `BOOTSTRAP_ADMIN_PASSWORD` is strictly required.

## Available Scripts

| Script | Description |
|---|---|
| `npm start` | Start production HTTP server |
| `npm run dev` | Start server with `--watch` auto-reload |
| `npm run db:migrate` | Run pending forward-only SQLite migrations |
| `npm run db:seed` | Idempotent station + bootstrap MasterAdmin seeding |
| `npm run db:backup` | Online SQLite backup + `PRAGMA integrity_check` + SHA-256 |
| `npm test` | Run unit, integration, security, and E2E test suites |
| `npm run test:load` | Execute built-in Node.js concurrent HTTP load benchmark |
| `npm run check` | Syntax-check core server and frontend entrypoints |

## Documentation

- [Baseline Audit Report](docs/AUDIT_BASELINE.md)
- [System Architecture & ADRs](docs/ARCHITECTURE.md)
- [REST & Legacy RPC API Reference](docs/API.md)
- [Database Setup, Migrations & Backup](docs/DATABASE.md)
- [Deployment & Scaling Guide](docs/DEPLOYMENT.md)
- [User & Administrator Manual](docs/USER_GUIDE.md)
- [Security Audit Report](docs/SECURITY_AUDIT.md)
- [Performance & Load Testing Report](docs/PERFORMANCE_REPORT.md)

The original single-file client snapshot is preserved at [legacy/index.html](legacy/index.html) for audit traceability.
