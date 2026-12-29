# Database Architecture, Setup & Recovery

## 1. Engine & Configuration

### Default Runtime (SQLite via Node.js 22 `node:sqlite`)
Enabled pragmas in [src/db/database.js](../src/db/database.js):
- `PRAGMA foreign_keys = ON;` — strict referential integrity.
- `PRAGMA journal_mode = WAL;` — concurrent readers + single writer without read blocking.
- `PRAGMA synchronous = NORMAL;` — durable WAL performance balance.
- `PRAGMA busy_timeout = 5000;` — wait up to 5 seconds on brief write contention.
- `PRAGMA temp_store = MEMORY;` — faster sorting and aggregations.
- `PRAGMA cache_size = -16000;` — 16 MB page cache.

### Multi-Node Scaling (PostgreSQL 16+)
An equivalent normalized DDL schema is provided at [src/db/postgres_schema.sql](../src/db/postgres_schema.sql) and wired into the `postgres` profile in [docker-compose.yml](../docker-compose.yml).

## 2. Tables & Relationships

| Table | Purpose | Key Constraints |
|---|---|---|
| `stations` | Station directory & archival thresholds | `code UNIQUE`, `name UNIQUE`, `archive_threshold >= 10` |
| `users` | Staff accounts & lockout tracking | `username UNIQUE COLLATE NOCASE`, `role CHECK (6 roles)` |
| `sessions` | Server-side opaque sessions | `token_hash UNIQUE`, `FK user_id ON DELETE CASCADE` |
| `upload_batches` | MPD upload audit metadata | `FK station_id`, `FK uploaded_by` |
| `shipments` | Core parcel ledger | `UNIQUE (station_id, normalized_tracking_id)`, `amount >= 0` |
| `scan_events` | Immutable scan sync history | `idempotency_key UNIQUE`, `FK shipment_id`, `FK station_id` |
| `archive_batches` | Historical archive partitions | `batch_label UNIQUE`, `trigger_type IN ('AUTO','MANUAL')` |
| `photo_proofs` | Delivery/exception photo metadata | `file_key UNIQUE`, `mime_type CHECK (jpeg/png/webp)` |
| `audit_logs` | Append-only security & ops trail | Triggers block `UPDATE` and `DELETE` |
| `system_settings` | Operational key-value settings | `key PRIMARY KEY` |

## 3. Migrations & Seeding

```bash
# Apply forward-only transactional migrations
npm run db:migrate

# Idempotently seed default station + MasterAdmin
BOOTSTRAP_ADMIN_PASSWORD='StrongPassword123' npm run db:seed
```

## 4. Backup & Disaster Recovery

```bash
# Online hot backup (safe while server is running) + integrity_check + SHA-256
npm run db:backup
```

Backups are written to `BACKUP_DIR` (`./data/backups` by default). Each backup is automatically verified using `PRAGMA integrity_check` and printed with its SHA-256 digest.

### Restore Procedure
1. Stop the application cleanly (`SIGTERM`).
2. Copy the verified backup file over `DB_PATH` (`./data/edelivery.sqlite`), removing stale `-wal` and `-shm` files.
3. Run `npm run db:migrate` to confirm schema version alignment.
4. Restart the application and verify `GET /readyz` returns `{"status":"ready"}`.
