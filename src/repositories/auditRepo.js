'use strict';

function createAuditRepo(db) {
  const stmts = {
    insert: db.prepare(`
      INSERT INTO audit_logs (
        id, actor_user_id, actor_username, actor_role, station_id,
        action, entity_type, entity_id, ip_address, metadata_json, severity, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
  };

  return {
    append: (entry) => {
      stmts.insert.run(
        entry.id,
        entry.actorUserId || null,
        entry.actorUsername || 'system',
        entry.actorRole || 'system',
        entry.stationId || '',
        entry.action,
        entry.entityType,
        entry.entityId || '',
        entry.ipAddress || '',
        JSON.stringify(entry.metadata || {}),
        entry.severity || 'INFO',
        entry.createdAt
      );
    },
    query: ({ stationId, action, severity, limit = 100, offset = 0 } = {}) => {
      const where = [];
      const params = [];
      if (stationId && stationId !== 'ALL') {
        where.push('station_id = ?');
        params.push(stationId);
      }
      if (action) {
        where.push('action LIKE ?');
        params.push(`%${action}%`);
      }
      if (severity) {
        where.push('severity = ?');
        params.push(severity);
      }
      const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const total = db.prepare(`SELECT COUNT(*) AS cnt FROM audit_logs ${clause}`).get(...params).cnt;
      const rows = db.prepare(`
        SELECT id, actor_user_id AS actorUserId, actor_username AS actorUsername,
               actor_role AS actorRole, station_id AS stationId, action,
               entity_type AS entityType, entity_id AS entityId, ip_address AS ipAddress,
               metadata_json AS metadataJson, severity, created_at AS createdAt
        FROM audit_logs ${clause}
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
      `).all(...params, limit, offset);
      return {
        total,
        rows: rows.map((r) => {
          let metadata = {};
          try { metadata = JSON.parse(r.metadataJson || '{}'); } catch { metadata = {}; }
          return { ...r, metadata };
        })
      };
    }
  };
}

module.exports = { createAuditRepo };
