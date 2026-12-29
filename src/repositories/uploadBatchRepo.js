'use strict';

function createUploadBatchRepo(db) {
  const stmts = {
    insert: db.prepare(`
      INSERT INTO upload_batches (
        id, station_id, uploaded_by, file_name, file_type,
        total_rows, added_count, duplicate_count, invalid_count, upload_date, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    list: db.prepare(`
      SELECT b.id, b.station_id AS stationId, st.name AS stationName,
             u.username AS uploadedByUsername, b.file_name AS fileName, b.file_type AS fileType,
             b.total_rows AS totalRows, b.added_count AS addedCount,
             b.duplicate_count AS duplicateCount, b.invalid_count AS invalidCount,
             b.upload_date AS uploadDate, b.created_at AS createdAt
      FROM upload_batches b
      JOIN stations st ON st.id = b.station_id
      JOIN users u ON u.id = b.uploaded_by
      WHERE (? = 'ALL' OR b.station_id = ?)
      ORDER BY b.created_at DESC
      LIMIT ?
    `)
  };

  return {
    create: (b) => {
      stmts.insert.run(
        b.id, b.stationId, b.uploadedBy, b.fileName, b.fileType,
        b.totalRows, b.addedCount, b.duplicateCount, b.invalidCount, b.uploadDate, b.createdAt
      );
    },
    list: (stationId = 'ALL', limit = 50) => stmts.list.all(stationId, stationId, limit)
  };
}

module.exports = { createUploadBatchRepo };
