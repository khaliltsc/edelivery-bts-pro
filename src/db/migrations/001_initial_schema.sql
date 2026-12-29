-- 001_initial_schema.sql
-- Normalized relational schema for eDelivery BTS Pro (SQLite WAL + strict foreign keys)

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stations (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL DEFAULT '',
  supervisor_default TEXT NOT NULL DEFAULT '',
  external_sheet_id TEXT NOT NULL DEFAULT '',
  archive_threshold INTEGER NOT NULL DEFAULT 10000 CHECK (archive_threshold >= 10),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('MasterAdmin', 'SuperAdmin', 'Admin', 'SubAdmin', 'Scanner', 'DA')),
  associate_id TEXT NOT NULL DEFAULT '',
  supervisor_name TEXT NOT NULL DEFAULT '',
  station_id TEXT NOT NULL DEFAULT 'ALL',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until TEXT,
  last_login_at TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  user_id TEXT NOT NULL,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS upload_batches (
  id TEXT PRIMARY KEY,
  station_id TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  file_name TEXT NOT NULL DEFAULT 'manual',
  file_type TEXT NOT NULL DEFAULT 'json',
  total_rows INTEGER NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  added_count INTEGER NOT NULL DEFAULT 0 CHECK (added_count >= 0),
  duplicate_count INTEGER NOT NULL DEFAULT 0 CHECK (duplicate_count >= 0),
  invalid_count INTEGER NOT NULL DEFAULT 0 CHECK (invalid_count >= 0),
  upload_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (station_id) REFERENCES stations(id) ON DELETE RESTRICT,
  FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS archive_batches (
  id TEXT PRIMARY KEY,
  batch_label TEXT NOT NULL UNIQUE,
  station_id TEXT NOT NULL,
  triggered_by TEXT,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('AUTO', 'MANUAL')),
  row_count INTEGER NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  cutoff_date TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  restored_at TEXT,
  FOREIGN KEY (station_id) REFERENCES stations(id) ON DELETE RESTRICT,
  FOREIGN KEY (triggered_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS shipments (
  id TEXT PRIMARY KEY,
  tracking_id TEXT NOT NULL,
  normalized_tracking_id TEXT NOT NULL,
  station_id TEXT NOT NULL,
  upload_batch_id TEXT,
  associate_name TEXT NOT NULL DEFAULT 'Unassigned',
  associate_id TEXT NOT NULL DEFAULT 'N/A',
  supervisor_name TEXT NOT NULL DEFAULT '',
  seller_name TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0 CHECK (amount >= 0),
  pickup_status TEXT NOT NULL DEFAULT 'Pickup Done',
  bts_status TEXT NOT NULL DEFAULT 'Pending' CHECK (bts_status IN ('Pending', 'BTS Done', 'Fallback Resolved', 'Exception', 'Returned')),
  scan_time TEXT NOT NULL DEFAULT '',
  scanned_by TEXT,
  scan_source TEXT NOT NULL DEFAULT '',
  record_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  archive_batch_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (station_id, normalized_tracking_id),
  FOREIGN KEY (station_id) REFERENCES stations(id) ON DELETE RESTRICT,
  FOREIGN KEY (upload_batch_id) REFERENCES upload_batches(id) ON DELETE SET NULL,
  FOREIGN KEY (scanned_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (archive_batch_id) REFERENCES archive_batches(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS scan_events (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE,
  shipment_id TEXT,
  station_id TEXT NOT NULL,
  normalized_tracking_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('SCAN', 'FALLBACK', 'REOPEN', 'EXCEPTION')),
  is_fallback INTEGER NOT NULL DEFAULT 0 CHECK (is_fallback IN (0, 1)),
  previous_status TEXT NOT NULL DEFAULT '',
  new_status TEXT NOT NULL DEFAULT '',
  scanned_by TEXT,
  client_scan_time TEXT NOT NULL DEFAULT '',
  server_scan_time TEXT NOT NULL,
  sync_source TEXT NOT NULL DEFAULT 'web',
  matched INTEGER NOT NULL DEFAULT 0 CHECK (matched IN (0, 1)),
  FOREIGN KEY (shipment_id) REFERENCES shipments(id) ON DELETE SET NULL,
  FOREIGN KEY (station_id) REFERENCES stations(id) ON DELETE RESTRICT,
  FOREIGN KEY (scanned_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS photo_proofs (
  id TEXT PRIMARY KEY,
  shipment_id TEXT,
  station_id TEXT NOT NULL,
  normalized_tracking_id TEXT NOT NULL,
  seller_name TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0 CHECK (amount >= 0),
  address TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT NOT NULL,
  file_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL DEFAULT 'photo',
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  file_size INTEGER NOT NULL CHECK (file_size > 0),
  sha256_hash TEXT NOT NULL,
  remarks TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (shipment_id) REFERENCES shipments(id) ON DELETE SET NULL,
  FOREIGN KEY (station_id) REFERENCES stations(id) ON DELETE RESTRICT,
  FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_username TEXT NOT NULL DEFAULT 'system',
  actor_role TEXT NOT NULL DEFAULT 'system',
  station_id TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  severity TEXT NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'WARN', 'CRITICAL')),
  created_at TEXT NOT NULL,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

-- Enforce append-only immutability on audit_logs
CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs is append-only');
END;
