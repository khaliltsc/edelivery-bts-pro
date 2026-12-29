'use strict';

function createSessionRepo(db) {
  const stmts = {
    insert: db.prepare(`
      INSERT INTO sessions (id, token_hash, csrf_token, user_id, ip_address, user_agent, expires_at, created_at, last_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    findActive: db.prepare(`
      SELECT * FROM sessions
      WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?
    `),
    touch: db.prepare(`UPDATE sessions SET last_seen_at = ? WHERE id = ?`),
    revokeById: db.prepare(`UPDATE sessions SET revoked_at = ? WHERE id = ?`),
    revokeByUser: db.prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`),
    purgeExpired: db.prepare(`DELETE FROM sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL`)
  };

  return {
    create: (s) => {
      stmts.insert.run(
        s.id, s.tokenHash, s.csrfToken, s.userId,
        s.ipAddress || '', String(s.userAgent || '').slice(0, 300),
        s.expiresAt, s.createdAt, s.lastSeenAt
      );
    },
    findActiveByTokenHash: (tokenHash, nowIso = new Date().toISOString()) => {
      return stmts.findActive.get(tokenHash, nowIso) || null;
    },
    touch: (id) => stmts.touch.run(new Date().toISOString(), id),
    revokeById: (id) => stmts.revokeById.run(new Date().toISOString(), id),
    revokeByUser: (userId) => stmts.revokeByUser.run(new Date().toISOString(), userId),
    purgeExpired: (nowIso = new Date().toISOString()) => stmts.purgeExpired.run(nowIso).changes
  };
}

module.exports = { createSessionRepo };
