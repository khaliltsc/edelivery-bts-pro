'use strict';

function createStationRepo(db) {
  const stmts = {
    listActive: db.prepare(`
      SELECT id, code, name, city, supervisor_default AS supervisorDefault,
             external_sheet_id AS externalSheetId, archive_threshold AS archiveThreshold,
             is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt
      FROM stations WHERE is_active = 1 ORDER BY name ASC
    `),
    listAll: db.prepare(`
      SELECT id, code, name, city, supervisor_default AS supervisorDefault,
             external_sheet_id AS externalSheetId, archive_threshold AS archiveThreshold,
             is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt
      FROM stations ORDER BY name ASC
    `),
    findById: db.prepare(`
      SELECT id, code, name, city, supervisor_default AS supervisorDefault,
             external_sheet_id AS externalSheetId, archive_threshold AS archiveThreshold,
             is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt
      FROM stations WHERE id = ?
    `),
    findByNameOrCode: db.prepare(`
      SELECT id FROM stations WHERE UPPER(name) = UPPER(?) OR UPPER(code) = UPPER(?)
    `),
    insert: db.prepare(`
      INSERT INTO stations (id, code, name, city, supervisor_default, external_sheet_id, archive_threshold, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `),
    update: db.prepare(`
      UPDATE stations
      SET name = ?, city = ?, supervisor_default = ?, external_sheet_id = ?,
          archive_threshold = ?, is_active = ?, updated_at = ?
      WHERE id = ?
    `)
  };

  return {
    list: (includeInactive = false) => (includeInactive ? stmts.listAll.all() : stmts.listActive.all()),
    findById: (id) => stmts.findById.get(id) || null,
    findByNameOrCode: (name, code) => stmts.findByNameOrCode.get(name, code) || null,
    create: (s) => {
      stmts.insert.run(
        s.id, s.code, s.name, s.city || '', s.supervisorDefault || '',
        s.externalSheetId || '', s.archiveThreshold, s.createdAt, s.updatedAt
      );
      return stmts.findById.get(s.id);
    },
    update: (id, patch) => {
      stmts.update.run(
        patch.name, patch.city, patch.supervisorDefault, patch.externalSheetId,
        patch.archiveThreshold, patch.isActive ? 1 : 0, patch.updatedAt, id
      );
      return stmts.findById.get(id);
    }
  };
}

module.exports = { createStationRepo };
