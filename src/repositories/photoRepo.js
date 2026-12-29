'use strict';

function createPhotoRepo(db) {
  const stmts = {
    insert: db.prepare(`
      INSERT INTO photo_proofs (
        id, shipment_id, station_id, normalized_tracking_id, seller_name, amount, address,
        uploaded_by, file_key, original_name, mime_type, file_size, sha256_hash, remarks, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    findById: db.prepare(`
      SELECT p.id, p.shipment_id AS shipmentId, p.station_id AS stationId, st.name AS stationName,
             p.normalized_tracking_id AS trackingId, p.seller_name AS sellerName,
             p.amount, p.address, p.uploaded_by AS uploadedBy, u.username AS uploadedByUsername,
             p.file_key AS fileKey, p.original_name AS originalName, p.mime_type AS mimeType,
             p.file_size AS fileSize, p.sha256_hash AS sha256Hash, p.remarks, p.created_at AS createdAt
      FROM photo_proofs p
      JOIN stations st ON st.id = p.station_id
      JOIN users u ON u.id = p.uploaded_by
      WHERE p.id = ?
    `),
    list: db.prepare(`
      SELECT p.id, p.shipment_id AS shipmentId, p.station_id AS stationId, st.name AS stationName,
             p.normalized_tracking_id AS trackingId, p.seller_name AS sellerName,
             p.amount, p.address, u.username AS uploadedByUsername,
             p.mime_type AS mimeType, p.file_size AS fileSize, p.remarks, p.created_at AS createdAt
      FROM photo_proofs p
      JOIN stations st ON st.id = p.station_id
      JOIN users u ON u.id = p.uploaded_by
      WHERE (? = 'ALL' OR p.station_id = ?)
      ORDER BY p.created_at DESC
      LIMIT ?
    `)
  };

  return {
    create: (p) => {
      stmts.insert.run(
        p.id, p.shipmentId || null, p.stationId, p.normalizedTrackingId,
        p.sellerName || '', p.amount || 0, p.address || '',
        p.uploadedBy, p.fileKey, p.originalName || 'photo',
        p.mimeType, p.fileSize, p.sha256Hash, p.remarks || '', p.createdAt
      );
      return stmts.findById.get(p.id);
    },
    findById: (id) => stmts.findById.get(id) || null,
    list: (stationId = 'ALL', limit = 100) => stmts.list.all(stationId, stationId, Math.min(200, Math.max(1, limit)))
  };
}

module.exports = { createPhotoRepo };
