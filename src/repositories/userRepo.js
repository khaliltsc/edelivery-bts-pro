'use strict';

function createUserRepo(db) {
  const stmts = {
    findByUsername: db.prepare(`SELECT * FROM users WHERE username = ?`),
    findById: db.prepare(`SELECT * FROM users WHERE id = ?`),
    listAllSafe: db.prepare(`
      SELECT id, username, full_name AS fullName, role, associate_id AS associateId,
             supervisor_name AS supervisorName, station_id AS stationId, is_active AS isActive,
             failed_attempts AS failedAttempts, locked_until AS lockedUntil,
             last_login_at AS lastLoginAt, must_change_password AS mustChangePassword,
             created_at AS createdAt, updated_at AS updatedAt
      FROM users ORDER BY created_at DESC
    `),
    listByStationSafe: db.prepare(`
      SELECT id, username, full_name AS fullName, role, associate_id AS associateId,
             supervisor_name AS supervisorName, station_id AS stationId, is_active AS isActive,
             failed_attempts AS failedAttempts, locked_until AS lockedUntil,
             last_login_at AS lastLoginAt, must_change_password AS mustChangePassword,
             created_at AS createdAt, updated_at AS updatedAt
      FROM users WHERE station_id = ? ORDER BY created_at DESC
    `),
    insert: db.prepare(`
      INSERT INTO users (
        id, username, full_name, password_hash, password_salt, role,
        associate_id, supervisor_name, station_id, is_active,
        must_change_password, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `),
    recordLoginSuccess: db.prepare(`
      UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?
    `),
    recordLoginFailure: db.prepare(`
      UPDATE users SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?
    `),
    updateProfile: db.prepare(`
      UPDATE users
      SET full_name = ?, role = ?, associate_id = ?, supervisor_name = ?,
          station_id = ?, is_active = ?, updated_at = ?
      WHERE id = ?
    `),
    updatePassword: db.prepare(`
      UPDATE users
      SET password_hash = ?, password_salt = ?, must_change_password = 0,
          failed_attempts = 0, locked_until = NULL, updated_at = ?
      WHERE id = ?
    `)
  };

  function toSafe(u) {
    if (!u) return null;
    return {
      id: u.id,
      username: u.username,
      fullName: u.full_name ?? u.fullName,
      role: u.role,
      associateId: u.associate_id ?? u.associateId ?? '',
      supervisorName: u.supervisor_name ?? u.supervisorName ?? '',
      stationId: u.station_id ?? u.stationId ?? 'ALL',
      isActive: Boolean(u.is_active ?? u.isActive),
      failedAttempts: Number(u.failed_attempts ?? u.failedAttempts ?? 0),
      lockedUntil: u.locked_until ?? u.lockedUntil ?? null,
      lastLoginAt: u.last_login_at ?? u.lastLoginAt ?? null,
      mustChangePassword: Boolean(u.must_change_password ?? u.mustChangePassword),
      createdAt: u.created_at ?? u.createdAt,
      updatedAt: u.updated_at ?? u.updatedAt
    };
  }

  return {
    findByUsername: (username) => stmts.findByUsername.get(username) || null,
    findById: (id) => stmts.findById.get(id) || null,
    findByIdSafe: (id) => toSafe(stmts.findById.get(id)),
    listSafe: (stationId) => (stationId && stationId !== 'ALL'
      ? stmts.listByStationSafe.all(stationId).map(toSafe)
      : stmts.listAllSafe.all().map(toSafe)),
    create: (u) => {
      stmts.insert.run(
        u.id, u.username, u.fullName || '', u.passwordHash, u.passwordSalt, u.role,
        u.associateId || '', u.supervisorName || '', u.stationId,
        u.mustChangePassword ? 1 : 0, u.createdAt, u.updatedAt
      );
      return toSafe(stmts.findById.get(u.id));
    },
    recordLoginSuccess: (id, nowIso) => stmts.recordLoginSuccess.run(nowIso, nowIso, id),
    recordLoginFailure: (id, attempts, lockedUntil, nowIso) => stmts.recordLoginFailure.run(attempts, lockedUntil, nowIso, id),
    updateProfile: (id, patch) => {
      stmts.updateProfile.run(
        patch.fullName, patch.role, patch.associateId, patch.supervisorName,
        patch.stationId, patch.isActive ? 1 : 0, patch.updatedAt, id
      );
      return toSafe(stmts.findById.get(id));
    },
    updatePassword: (id, hash, salt, nowIso) => stmts.updatePassword.run(hash, salt, nowIso, id)
  };
}

module.exports = { createUserRepo };
