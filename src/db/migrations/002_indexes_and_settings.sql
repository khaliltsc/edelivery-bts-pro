-- 002_indexes_and_settings.sql
-- Query optimization indexes and default operational settings

CREATE INDEX IF NOT EXISTS idx_shipments_station_date_archived
  ON shipments(station_id, record_date, is_archived);

CREATE INDEX IF NOT EXISTS idx_shipments_station_status_archived
  ON shipments(station_id, bts_status, is_archived);

CREATE INDEX IF NOT EXISTS idx_shipments_norm_tracking
  ON shipments(normalized_tracking_id);

CREATE INDEX IF NOT EXISTS idx_shipments_assoc_status
  ON shipments(station_id, associate_id, bts_status, is_archived);

CREATE INDEX IF NOT EXISTS idx_shipments_archive_batch
  ON shipments(archive_batch_id);

CREATE INDEX IF NOT EXISTS idx_scan_events_station_time
  ON scan_events(station_id, server_scan_time DESC);

CREATE INDEX IF NOT EXISTS idx_scan_events_tracking
  ON scan_events(normalized_tracking_id);

CREATE INDEX IF NOT EXISTS idx_sessions_user
  ON sessions(user_id);

CREATE INDEX IF NOT EXISTS idx_sessions_expires
  ON sessions(expires_at);

CREATE INDEX IF NOT EXISTS idx_audit_created
  ON audit_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_entity
  ON audit_logs(entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_photo_station_created
  ON photo_proofs(station_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_photo_tracking
  ON photo_proofs(normalized_tracking_id);

CREATE INDEX IF NOT EXISTS idx_upload_batches_station_date
  ON upload_batches(station_id, upload_date DESC);

CREATE INDEX IF NOT EXISTS idx_users_station_role
  ON users(station_id, role, is_active);

INSERT OR IGNORE INTO system_settings (key, value, description, updated_at) VALUES
  ('archive_threshold_default', '10000', 'Default active shipment row count before archival is recommended or auto-triggered.', datetime('now')),
  ('auto_archive_on_upload', 'true', 'Automatically archive oldest completed shipments when active rows exceed station threshold during MPD upload.', datetime('now')),
  ('scan_duplicate_cooldown_ms', '180', 'Client-side duplicate barcode debounce cooldown in milliseconds.', datetime('now')),
  ('default_timezone', 'Asia/Kolkata', 'Operational station timezone for date rollovers and scan timestamps.', datetime('now'));
