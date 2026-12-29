'use strict';

function createScanRepo(db) {
  const stmts = {
    findByIdempotency: db.prepare(`SELECT * FROM scan_events WHERE idempotency_key = ?`),
    insert: db.prepare(`
      INSERT INTO scan_events (
        id, idempotency_key, shipment_id, station_id, normalized_tracking_id,
        action, is_fallback, previous_status, new_status, scanned_by,
        client_scan_time, server_scan_time, sync_source, matched
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    listRecent: db.prepare(`
      SELECT e.id, e.idempotency_key AS idempotencyKey, e.shipment_id AS shipmentId,
             e.station_id AS stationId, e.normalized_tracking_id AS trackingId,
             e.action, e.is_fallback AS isFallback, e.previous_status AS previousStatus,
             e.new_status AS newStatus, u.username AS scannedByUsername,
             e.client_scan_time AS clientScanTime, e.server_scan_time AS serverScanTime,
             e.sync_source AS syncSource, e.matched
      FROM scan_events e
      LEFT JOIN users u ON u.id = e.scanned_by
      WHERE (? = 'ALL' OR e.station_id = ?)
      ORDER BY e.server_scan_time DESC
      LIMIT ?
    `)
  };

  return {
    findByIdempotency: (key) => (key ? stmts.findByIdempotency.get(key) || null : null),
    insert: (ev) => {
      stmts.insert.run(
        ev.id, ev.idempotencyKey || null, ev.shipmentId || null, ev.stationId,
        ev.normalizedTrackingId, ev.action, ev.isFallback ? 1 : 0,
        ev.previousStatus || '', ev.newStatus || '', ev.scannedBy || null,
        ev.clientScanTime || '', ev.serverScanTime, ev.syncSource || 'web',
        ev.matched ? 1 : 0
      );
    },
    listRecent: (stationId = 'ALL', limit = 50) => {
      return stmts.listRecent.all(stationId, stationId, Math.min(200, Math.max(1, limit)))
        .map((r) => ({ ...r, isFallback: Boolean(r.isFallback), matched: Boolean(r.matched) }));
    }
  };
}

module.exports = { createScanRepo };
