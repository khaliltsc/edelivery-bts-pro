-- PostgreSQL 16+ Production Reference Schema for eDelivery BTS Pro
-- Use with PgBouncer transaction pooling for multi-node 5,000–10,000+ concurrent user deployments.

CREATE TABLE IF NOT EXISTS stations (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL DEFAULT '',
  supervisor_default TEXT NOT NULL DEFAULT '',
  external_sheet_id TEXT NOT NULL DEFAULT '',
  archive_threshold INTEGER NOT NULL DEFAULT 10000 CHECK (archive_threshold >= 10),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username VARCHAR(64) NOT NULL UNIQUE,
  full_name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('MasterAdmin', 'SuperAdmin', 'Admin', 'SubAdmin', 'Scanner', 'DA')),
  associate_id TEXT NOT NULL DEFAULT '',
  supervisor_name TEXT NOT NULL DEFAULT '',
  station_id TEXT NOT NULL DEFAULT 'ALL',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_users_username_lower ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS upload_batches (
  id TEXT PRIMARY KEY,
  station_id TEXT NOT NULL REFERENCES stations(id) ON DELETE RESTRICT,
  uploaded_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  file_name TEXT NOT NULL DEFAULT 'manual',
  file_type TEXT NOT NULL DEFAULT 'json',
  total_rows INTEGER NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  added_count INTEGER NOT NULL DEFAULT 0 CHECK (added_count >= 0),
  duplicate_count INTEGER NOT NULL DEFAULT 0 CHECK (duplicate_count >= 0),
  invalid_count INTEGER NOT NULL DEFAULT 0 CHECK (invalid_count >= 0),
  upload_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS archive_batches (
  id TEXT PRIMARY KEY,
  batch_label TEXT NOT NULL UNIQUE,
  station_id TEXT NOT NULL REFERENCES stations(id) ON DELETE RESTRICT,
  triggered_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('AUTO', 'MANUAL')),
  row_count INTEGER NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  cutoff_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  restored_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS shipments (
  id TEXT PRIMARY KEY,
  tracking_id TEXT NOT NULL,
  normalized_tracking_id TEXT NOT NULL,
  station_id TEXT NOT NULL REFERENCES stations(id) ON DELETE RESTRICT,
  upload_batch_id TEXT REFERENCES upload_batches(id) ON DELETE SET NULL,
  associate_name TEXT NOT NULL DEFAULT 'Unassigned',
  associate_id TEXT NOT NULL DEFAULT 'N/A',
  supervisor_name TEXT NOT NULL DEFAULT '',
  seller_name TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  pickup_status TEXT NOT NULL DEFAULT 'Pickup Done',
  bts_status TEXT NOT NULL DEFAULT 'Pending' CHECK (bts_status IN ('Pending', 'BTS Done', 'Fallback Resolved', 'Exception', 'Returned')),
  scan_time TEXT NOT NULL DEFAULT '',
  scanned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  scan_source TEXT NOT NULL DEFAULT '',
  record_date DATE NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  archive_batch_id TEXT REFERENCES archive_batches(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (station_id, normalized_tracking_id)
);

CREATE INDEX IF NOT EXISTS idx_pg_shipments_station_date_arch
  ON shipments(station_id, record_date, is_archived);
CREATE INDEX IF NOT EXISTS idx_pg_shipments_station_status_arch
  ON shipments(station_id, bts_status, is_archived);
CREATE INDEX IF NOT EXISTS idx_pg_shipments_norm_tid
  ON shipments(normalized_tracking_id);

CREATE TABLE IF NOT EXISTS scan_events (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE,
  shipment_id TEXT REFERENCES shipments(id) ON DELETE SET NULL,
  station_id TEXT NOT NULL REFERENCES stations(id) ON DELETE RESTRICT,
  normalized_tracking_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('SCAN', 'FALLBACK', 'REOPEN', 'EXCEPTION')),
  is_fallback BOOLEAN NOT NULL DEFAULT FALSE,
  previous_status TEXT NOT NULL DEFAULT '',
  new_status TEXT NOT NULL DEFAULT '',
  scanned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  client_scan_time TEXT NOT NULL DEFAULT '',
  server_scan_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sync_source TEXT NOT NULL DEFAULT 'web',
  matched BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS photo_proofs (
  id TEXT PRIMARY KEY,
  shipment_id TEXT REFERENCES shipments(id) ON DELETE SET NULL,
  station_id TEXT NOT NULL REFERENCES stations(id) ON DELETE RESTRICT,
  normalized_tracking_id TEXT NOT NULL,
  seller_name TEXT NOT NULL DEFAULT '',
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  address TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  file_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL DEFAULT 'photo',
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  file_size INTEGER NOT NULL CHECK (file_size > 0),
  sha256_hash CHAR(64) NOT NULL,
  remarks TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_username TEXT NOT NULL DEFAULT 'system',
  actor_role TEXT NOT NULL DEFAULT 'system',
  station_id TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  severity TEXT NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'WARN', 'CRITICAL')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
