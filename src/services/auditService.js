'use strict';
const { generateId } = require('../utils/crypto');

function createAuditService({ auditRepo }) {
  function log({ actor, action, entityType, entityId = '', stationId = '', ipAddress = '', metadata = {}, severity = 'INFO' }) {
    auditRepo.append({
      id: generateId('AUD'),
      actorUserId: actor?.id || null,
      actorUsername: actor?.username || 'system',
      actorRole: actor?.role || 'system',
      stationId: stationId || actor?.stationId || '',
      action,
      entityType,
      entityId: String(entityId || ''),
      ipAddress: ipAddress || '',
      metadata,
      severity,
      createdAt: new Date().toISOString()
    });
  }

  function query(params) {
    return auditRepo.query(params);
  }

  return { log, query };
}

module.exports = { createAuditService };
