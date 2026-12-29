# Phase 2: System Architecture & Technical Design

## 1. Architectural Overview

`eDelivery BTS Pro` is transformed from a static single-file client into a **zero-dependency, production-grade full-stack Node.js 22 application** using clean layered architecture:

```
Browser / Mobile Scanner / Legacy Client
   │
   ▼  (HTTPS via reverse proxy in prod)
┌──────────────────────────────────────────────────────────┐
│ HTTP Server (src/server.js)                              │
│  ├─ Security Headers Middleware (CSP, HSTS, X-Frame)     │
│  ├─ Sliding-Window Rate Limiter (IP + Auth routes)       │
│  ├─ Bounded Body Parser (JSON/Raw DoS protection)        │
│  ├─ Static Asset Server (path-traversal safe, gzip, ETag)│
│  ├─ REST API Router (/api/v1/*)                          │
│  └─ Legacy Apps Script Compat Adapter (POST /api/gas)    │
└──────────────────────────┬───────────────────────────────┘
                           ▼
┌──────────────────────────────────────────────────────────┐
│ Middleware: Auth (HttpOnly Cookie + Bearer) + CSRF + RBAC│
└──────────────────────────┬───────────────────────────────┘
                           ▼
┌──────────────────────────────────────────────────────────┐
│ Services (Business Logic, Transactions, Validation)      │
│  Auth · Station · User · Shipment · Scan · Report        │
│  Archive · Photo · Audit                                 │
└──────────────────────────┬───────────────────────────────┘
                           ▼
┌──────────────────────────────────────────────────────────┐
│ Repositories (Prepared SQL Statements, Parameterized)    │
└──────────────────────────┬───────────────────────────────┘
                           ▼
┌──────────────────────────────────────────────────────────┐
│ Database: node:sqlite (WAL, FK=ON, busy_timeout=5000)    │
│ + PostgreSQL 16 Reference Schema (docker-compose.yml)    │
└──────────────────────────────────────────────────────────┘
```

## 2. Key Architecture Decision Records (ADRs)

### ADR-001: Zero-Dependency Pure Node.js 22 Stack
- **Decision:** Build backend, database access, crypto, CSV/XLSX processing, HTTP routing, rate limiting, logging, and automated tests using Node.js 22 built-in modules (`node:http`, `node:sqlite`, `node:crypto`, `node:zlib`, `node:fs`, `node:test`).
- **Rationale:** Matches existing minimal stack philosophy, eliminates third-party npm supply-chain CVEs, requires zero build step, operates fully offline in restricted networks (`registry.npmjs.org` unreachable in VM), and delivers minimal memory footprint and high request throughput.

### ADR-002: Embedded SQLite (`WAL` Mode) + PostgreSQL 16 Production Parity
- **Decision:** Default runtime uses `node:sqlite` (`DatabaseSync`) with `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, `PRAGMA synchronous = NORMAL`, `PRAGMA busy_timeout = 5000`, and forward-only transactional migrations. An equivalent normalized PostgreSQL 16 DDL is maintained at `src/db/postgres_schema.sql` alongside `docker-compose.yml`.
- **Rationale:** Enables immediate single-node deployment and full integration/E2E verification with real ACID transactions, FKs, constraints, and indexes, while providing a documented migration path to horizontally scaled multi-node PostgreSQL deployments for 5,000–10,000+ concurrent users.

### ADR-003: Session Architecture & Security Model
- **Decision:** Opaque CSPRNG 256-bit tokens stored strictly as SHA-256 hashes in the `sessions` table. Delivered via `HttpOnly; SameSite=Strict` cookie (with `Secure` in HTTPS/prod) and supported via `Authorization: Bearer <token>` for API/CLI clients. Cookie-authenticated state-changing requests enforce `X-CSRF-Token`.
- **Passwords:** Hashed with `crypto.scryptSync` (N=16384, r=8, p=1, 64-byte derived key, 32-byte random salt) verified via `crypto.timingSafeEqual`.
- **Account Protection:** Failed login tracking with configurable lockout (default 5 attempts → 15 min lock).

### ADR-004: Role-Based Access Control (6-Tier Hierarchy)
| Role | Rank | Station Scope | Capabilities |
|---|---|---|---|
| `MasterAdmin` | 6 | Global (`ALL` or specific) | Full system control, stations, all roles, audit logs, settings, archives, restore |
| `SuperAdmin` | 5 | Global (`ALL` or specific) | Multi-station ops, create/manage Admin/SubAdmin/Scanner/DA, stations, archives, audit logs |
| `Admin` | 4 | Assigned station | Station ops, MPD upload, scan, reports, archive, create SubAdmin/Scanner/DA in own station |
| `SubAdmin` | 3 | Assigned station | Station ops, MPD upload, scan, reports, create Scanner/DA in own station |
| `Scanner` | 2 | Assigned station | Dashboard view, instant/offline barcode scanning, photo proof view |
| `DA` | 1 | Assigned station | View assigned/station shipments, upload delivery/exception photo proof, view own summary |

Privilege escalation is prevented server-side: actors cannot assign a role strictly equal to or above their own (except `MasterAdmin`), and station-scoped actors cannot read/mutate another station's resources.

### ADR-005: Pure Node.js OOXML `.xlsx` & RFC 4180 CSV
- **Decision:** Implement native ZIP/OOXML `.xlsx` writer and reader using `node:zlib` and safe XML escaping/entity parsing, plus RFC 4180 CSV parser/writer with formula-injection neutralization (`'`, leading `=`, `+`, `-`, `@`, `\t`, `\r`).
- **Rationale:** Removes external SheetJS CDN dependency and SRI risk while ensuring real Excel `.xlsx` import/export works offline and securely.

### ADR-006: Background Maintenance Jobs
- Periodic cleanup of expired/revoked sessions (`SESSION_CLEANUP_INTERVAL_MS`).
- Optional automatic archival evaluation on MPD ingest when active row count exceeds a station's `archive_threshold` (default `10,000`).
- Graceful shutdown (`SIGTERM`/`SIGINT`) stops accepting connections, flushes timers, checkpoints SQLite WAL, and closes DB cleanly.

### ADR-007: Backward Compatibility (`POST /api/gas`)
- Existing static clients posting `{ action, ... }` to `POST /api/gas` remain supported via a thin adapter that delegates into the exact same authenticated, validated, audited service layer. No auth bypasses exist on the legacy adapter.

### ADR-008: Horizontal Scaling Path (1k → 5k → 10k Concurrent Users)
- **Single node (Node 22 + SQLite WAL):** Efficient for 1,000 concurrent keep-alive readers and steady barcode scan ingestion.
- **Multi-process / Multi-node (5k–10k concurrent users):** Run multiple Node.js instances behind Nginx/HAProxy/Caddy with `cluster` or Kubernetes HPA, shared PostgreSQL 16 (PgBouncer transaction pooling), Redis for distributed rate limiting, S3-compatible object storage for photo proofs, and OS tuning (`ulimit -n 65536`, `net.core.somaxconn=65535`).
