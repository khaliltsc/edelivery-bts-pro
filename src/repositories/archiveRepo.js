'use strict';

function createArchiveRepo(db) {
  const stmts = {
    insert: db.prepare(`
      INSERT INTO archive_batches (id, batch_label, station_id, triggered_by, trigger_type, row_count, cutoff_date, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `),
    findById: db.prepare(`SELECT * FROM archive_batches WHERE id = ?`),
    markRestored: db.prepare(`UPDATE archive_batches SET restored_at = ? WHERE id = ?`),
    list: db.prepare(`
      SELECT a.id, a.batch_label AS batchLabel, a.station_id AS stationId, st.name AS stationName,
             a.trigger_type AS triggerType, a.row_count AS rowCount, a.cutoff_date AS cutoffDate,
             u.username AS triggeredByUsername, a.created_at AS createdAt, a.restored_at AS restoredAt
      FROM archive_batches a
      JOIN stations st ON st.id = a.station_id
      LEFT JOIN users u ON u.id = a.triggered_by
      WHERE (? = 'ALL' OR a.station_id = ?)
      ORDER BY a.created_at DESC
      LIMIT ?
    `)
  };

  return {
    create: (b) => {
      stmts.insert.run(
        b.id, b.batchLabel, b.stationId, b.triggeredBy || null,
        b.triggerType, b.rowCount, b.cutoffDate || '', b.createdAt
      );
      return stmts.findById.get(b.id);
    },
    findById: (id) => stmts.findById.get(id) || null,
    markRestored: (id, nowIso) => stmts.markRestored.run(nowIso, id),
    list: (stationId = 'ALL', limit = 100) => stmts.list.all(stationId, stationId, limit)
  };
}

module.exports = { createArchiveRepo };
