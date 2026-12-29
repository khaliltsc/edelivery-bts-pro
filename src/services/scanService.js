'use strict';
const { runInTransaction } = require('../db/database');
const { generateId } = require('../utils/crypto');
const { formatIstTimestamp } = require('../utils/dates');
const { normalizeTrackingId, sanitizeText } = require('../utils/validation');
const { BadRequestError } = require('../utils/errors');
const { canAccessStation } = require('../middleware/auth');

function createScanService({ db, shipmentRepo, scanRepo, auditService, config }) {
  function syncScans({ ctx, scans, stationId, ipAddress = '' }) {
    if (!Array.isArray(scans) || scans.length === 0) {
      throw new BadRequestError('Scans array must contain at least one entry.');
    }
    if (scans.length > 500) {
      throw new BadRequestError('Maximum 500 scans per sync batch.');
    }

    const now = new Date();
    const serverTimeIso = now.toISOString();
    const istFormatted = formatIstTimestamp(now, config.defaultTimezone);

    const acknowledgedIds = [];
    const results = [];
    let updated = 0;
    let skippedDuplicate = 0;
    let unmatched = 0;

    runInTransaction(db, () => {
      for (const item of scans) {
        const rawCode = item?.code || item?.trackingId || '';
        const normCode = normalizeTrackingId(rawCode);
        const clientId = sanitizeText(item?.idempotencyKey || item?.clientScanId || '', 120);
        if (!normCode) {
          if (clientId) acknowledgedIds.push(clientId);
          results.push({ code: rawCode, idempotencyKey: clientId, status: 'invalid' });
          continue;
        }

        // Idempotency guard prevents double-processing on network retry
        if (clientId) {
          const prior = scanRepo.findByIdempotency(clientId);
          if (prior) {
            skippedDuplicate++;
            acknowledgedIds.push(clientId);
            results.push({ code: normCode, idempotencyKey: clientId, status: 'duplicate_ack', matched: Boolean(prior.matched) });
            continue;
          }
        }

        const preferredStation = sanitizeText(item?.preferredStationId || stationId || ctx.user.stationId, 80);
        let shipment = null;
        if (preferredStation && preferredStation !== 'ALL') {
          if (!canAccessStation(ctx.user, preferredStation)) {
            results.push({ code: normCode, idempotencyKey: clientId, status: 'forbidden_station' });
            continue;
          }
          shipment = shipmentRepo.findByStationAndNorm(preferredStation, normCode);
        } else {
          shipment = shipmentRepo.findByNormAny(normCode);
        }

        const isFallback = Boolean(item?.isFallback);
        const targetStatus = isFallback ? 'Fallback Resolved' : 'BTS Done';
        const clientScanTime = sanitizeText(item?.offlineTime || item?.clientScanTime, 80) || istFormatted;
        const resolvedStationId = shipment ? shipment.station_id : (preferredStation !== 'ALL' ? preferredStation : ctx.user.stationId);

        if (shipment && canAccessStation(ctx.user, shipment.station_id)) {
          const prevStatus = shipment.bts_status;
          shipmentRepo.updateScan(
            shipment.id,
            targetStatus,
            clientScanTime,
            ctx.user.id,
            sanitizeText(item?.source, 40) || 'scanner',
            sanitizeText(item?.notes, 200),
            serverTimeIso
          );
          scanRepo.insert({
            id: generateId('SCN'),
            idempotencyKey: clientId || null,
            shipmentId: shipment.id,
            stationId: resolvedStationId,
            normalizedTrackingId: normCode,
            action: isFallback ? 'FALLBACK' : 'SCAN',
            isFallback,
            previousStatus: prevStatus,
            newStatus: targetStatus,
            scannedBy: ctx.user.id,
            clientScanTime,
            serverScanTime: serverTimeIso,
            syncSource: sanitizeText(item?.source, 40) || 'scanner',
            matched: true
          });
          updated++;
          if (clientId) acknowledgedIds.push(clientId);
          results.push({
            code: normCode,
            idempotencyKey: clientId,
            status: 'updated',
            previousStatus: prevStatus,
            newStatus: targetStatus,
            matched: true
          });
        } else {
          if (resolvedStationId && resolvedStationId !== 'ALL') {
            scanRepo.insert({
              id: generateId('SCN'),
              idempotencyKey: clientId || null,
              shipmentId: null,
              stationId: resolvedStationId,
              normalizedTrackingId: normCode,
              action: isFallback ? 'FALLBACK' : 'SCAN',
              isFallback,
              previousStatus: '',
              newStatus: 'UNMATCHED',
              scannedBy: ctx.user.id,
              clientScanTime,
              serverScanTime: serverTimeIso,
              syncSource: sanitizeText(item?.source, 40) || 'scanner',
              matched: false
            });
          }
          unmatched++;
          if (clientId) acknowledgedIds.push(clientId);
          results.push({
            code: normCode,
            idempotencyKey: clientId,
            status: 'unmatched',
            matched: false
          });
        }
      }
    });

    if (updated > 0 || unmatched > 0) {
      auditService.log({
        actor: ctx.user,
        action: 'SCAN_SYNC_BATCH',
        entityType: 'scan_event',
        stationId: stationId || ctx.user.stationId,
        ipAddress,
        metadata: { batchSize: scans.length, updated, unmatched, skippedDuplicate },
        severity: 'INFO'
      });
    }

    return {
      updated,
      unmatched,
      skippedDuplicate,
      acknowledgedIds,
      results
    };
  }

  function listRecent(stationId, limit = 50) {
    return scanRepo.listRecent(stationId, limit);
  }

  return { syncScans, listRecent };
}

module.exports = { createScanService };
