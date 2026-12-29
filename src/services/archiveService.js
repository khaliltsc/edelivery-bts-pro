'use strict';
const { runInTransaction } = require('../db/database');
const { generateId } = require('../utils/crypto');
const { NotFoundError, BadRequestError } = require('../utils/errors');

function createArchiveService({ db, shipmentRepo, archiveRepo, stationRepo, auditService, config }) {
  function runArchive({ ctx, stationId, triggerType = 'MANUAL', forceKeepCount = null, ipAddress = '' }) {
    const station = stationRepo.findById(stationId);
    if (!station) throw new NotFoundError('Station not found.');

    const threshold = forceKeepCount !== null ? Number(forceKeepCount) : Number(station.archiveThreshold || config.defaultArchiveThreshold);
    const activeCount = shipmentRepo.countActiveByStation(stationId);

    if (activeCount <= threshold && triggerType === 'AUTO') {
      return { archivedCount: 0, remainingCount: activeCount, archiveTab: '', batchId: null };
    }

    // For manual archive, archive completed rows exceeding threshold (or up to 5000 oldest completed rows if caller clicks manual cleanup)
    const excess = activeCount > threshold ? (activeCount - threshold) : 0;
    const toArchiveLimit = triggerType === 'MANUAL' && excess === 0 ? 5000 : excess;
    if (toArchiveLimit <= 0) {
      return { archivedCount: 0, remainingCount: activeCount, archiveTab: '', batchId: null };
    }

    const candidates = shipmentRepo.oldestCompletedIds(stationId, toArchiveLimit);
    if (candidates.length === 0) {
      return { archivedCount: 0, remainingCount: activeCount, archiveTab: '', batchId: null };
    }

    const now = new Date().toISOString();
    const dateStamp = now.slice(0, 10).replace(/-/g, '');
    const batchId = generateId('ARC');
    const batchLabel = `ARCHIVE_${station.code}_${dateStamp}_${batchId.slice(-4)}`;
    const cutoffDate = candidates[candidates.length - 1].record_date || '';

    runInTransaction(db, () => {
      archiveRepo.create({
        id: batchId,
        batchLabel,
        stationId,
        triggeredBy: ctx?.user?.id || null,
        triggerType,
        rowCount: candidates.length,
        cutoffDate,
        createdAt: now
      });
      for (const row of candidates) {
        shipmentRepo.markArchived(row.id, batchId, now);
      }
    });

    const remainingCount = shipmentRepo.countActiveByStation(stationId);
    auditService.log({
      actor: ctx?.user || { username: 'system', role: 'system' },
      action: triggerType === 'AUTO' ? 'ARCHIVE_AUTO' : 'ARCHIVE_MANUAL',
      entityType: 'archive_batch',
      entityId: batchId,
      stationId,
      ipAddress,
      metadata: { batchLabel, archivedCount: candidates.length, remainingCount, cutoffDate },
      severity: 'INFO'
    });

    return {
      archivedCount: candidates.length,
      remainingCount,
      archiveTab: batchLabel,
      batchId,
      cutoffDate
    };
  }

  function restoreBatch({ ctx, batchId, ipAddress = '' }) {
    const batch = archiveRepo.findById(batchId);
    if (!batch) throw new NotFoundError('Archive batch not found.');
    if (batch.restored_at) throw new BadRequestError('Archive batch has already been restored.');

    const now = new Date().toISOString();
    const restoredCount = runInTransaction(db, () => {
      const count = shipmentRepo.restoreByBatch(batchId, now);
      archiveRepo.markRestored(batchId, now);
      return count;
    });

    auditService.log({
      actor: ctx.user,
      action: 'ARCHIVE_RESTORED',
      entityType: 'archive_batch',
      entityId: batchId,
      stationId: batch.station_id,
      ipAddress,
      metadata: { batchLabel: batch.batch_label, restoredCount },
      severity: 'WARN'
    });

    return { batchId, batchLabel: batch.batch_label, restoredCount };
  }

  function listBatches(stationId) {
    return archiveRepo.list(stationId);
  }

  return { runArchive, restoreBatch, listBatches };
}

module.exports = { createArchiveService };
