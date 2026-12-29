'use strict';
const { generateId } = require('../utils/crypto');
const { sanitizeText, validateStationName, validateStationCode } = require('../utils/validation');
const { BadRequestError, ConflictError, NotFoundError } = require('../utils/errors');
const { isTopAdmin } = require('../middleware/auth');

function createStationService({ stationRepo, auditService, config }) {
  function listStationsForUser(user) {
    const all = stationRepo.list(isTopAdmin(user.role));
    if (isTopAdmin(user.role) || user.stationId === 'ALL') {
      return all;
    }
    return all.filter((s) => s.id === user.stationId);
  }

  function createStation({ ctx, payload, ipAddress = '' }) {
    const nameCheck = validateStationName(payload.stationName || payload.name);
    if (!nameCheck.ok) throw new BadRequestError(nameCheck.error);
    const code = validateStationCode(payload.code || nameCheck.value);
    if (stationRepo.findByNameOrCode(nameCheck.value, code)) {
      throw new ConflictError(`Station '${nameCheck.value}' already exists.`);
    }
    const threshold = Math.max(10, Math.min(1000000, Number.parseInt(payload.archiveThreshold, 10) || config.defaultArchiveThreshold));
    const now = new Date().toISOString();
    const station = stationRepo.create({
      id: generateId('STN'),
      code,
      name: nameCheck.value,
      city: sanitizeText(payload.city, 80),
      supervisorDefault: sanitizeText(payload.supervisorDefault, 100),
      externalSheetId: sanitizeText(payload.spreadsheetId || payload.externalSheetId, 200),
      archiveThreshold: threshold,
      createdAt: now,
      updatedAt: now
    });

    auditService.log({
      actor: ctx.user,
      action: 'STATION_CREATED',
      entityType: 'station',
      entityId: station.id,
      stationId: station.id,
      ipAddress,
      metadata: { name: station.name, code: station.code, archiveThreshold: threshold },
      severity: 'INFO'
    });
    return station;
  }

  function updateStation({ ctx, id, payload, ipAddress = '' }) {
    const existing = stationRepo.findById(id);
    if (!existing) throw new NotFoundError('Station not found.');
    const name = payload.name !== undefined ? validateStationName(payload.name) : { ok: true, value: existing.name };
    if (!name.ok) throw new BadRequestError(name.error);
    const threshold = payload.archiveThreshold !== undefined
      ? Math.max(10, Math.min(1000000, Number.parseInt(payload.archiveThreshold, 10) || existing.archiveThreshold))
      : existing.archiveThreshold;
    const updated = stationRepo.update(id, {
      name: name.value,
      city: payload.city !== undefined ? sanitizeText(payload.city, 80) : existing.city,
      supervisorDefault: payload.supervisorDefault !== undefined ? sanitizeText(payload.supervisorDefault, 100) : existing.supervisorDefault,
      externalSheetId: payload.externalSheetId !== undefined ? sanitizeText(payload.externalSheetId, 200) : existing.externalSheetId,
      archiveThreshold: threshold,
      isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : Boolean(existing.isActive),
      updatedAt: new Date().toISOString()
    });
    auditService.log({
      actor: ctx.user,
      action: 'STATION_UPDATED',
      entityType: 'station',
      entityId: id,
      stationId: id,
      ipAddress,
      metadata: { name: updated.name, isActive: Boolean(updated.isActive), archiveThreshold: updated.archiveThreshold }
    });
    return updated;
  }

  return { listStationsForUser, createStation, updateStation };
}

module.exports = { createStationService };
