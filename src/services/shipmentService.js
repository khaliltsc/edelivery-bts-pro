'use strict';
const { runInTransaction } = require('../db/database');
const { generateId } = require('../utils/crypto');
const { getTodayIso } = require('../utils/dates');
const { parseMpdRows, mapTabularRowsToMpd } = require('../utils/csv');
const { readXlsx } = require('../utils/xlsx');
const {
  normalizeTrackingId,
  isStrictIsoDate,
  sanitizeText,
  validateAmount,
  validateBtsStatus,
  clampPagination
} = require('../utils/validation');
const { BadRequestError, NotFoundError } = require('../utils/errors');

function createShipmentService({ db, shipmentRepo, stationRepo, uploadBatchRepo, archiveService, auditService, config }) {
  const DASHBOARD_CACHE_TTL_MS = 3000;
  const dashboardCache = new Map();

  function invalidateCache() {
    dashboardCache.clear();
  }

  function getDashboardData({ stationId, date, search, status, associateId, sortBy, sortDir, page, pageSize }) {
    const todayIso = getTodayIso(new Date(), config.defaultTimezone);
    const appliedDate = date === 'ALL'
      ? 'ALL'
      : (isStrictIsoDate(date) ? date : todayIso);

    const { page: p, pageSize: ps, offset } = clampPagination(page, pageSize, 500);
    const cleanSearch = sanitizeText(search, 100);
    const cacheKey = `${stationId || 'ALL'}|${appliedDate}|${cleanSearch}|${status || 'ALL'}|${associateId || 'ALL'}|${sortBy || 'createdAt'}|${sortDir || 'DESC'}|${p}|${ps}`;
    const cached = dashboardCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const filters = {
      stationId: stationId || 'ALL',
      date: appliedDate,
      search: cleanSearch,
      status: status || 'ALL',
      associateId: associateId || 'ALL',
      sortBy: sortBy || 'createdAt',
      sortDir: sortDir || 'DESC',
      limit: ps,
      offset
    };

    const { total, rows } = shipmentRepo.query(filters);
    const kpis = shipmentRepo.aggregateKpis(filters);
    const associateSummary = shipmentRepo.associateSummary({ ...filters, status: 'ALL' });
    const pendingAssociates = associateSummary.filter((a) => a.pendingCount > 0);
    const availableDates = shipmentRepo.availableDates(filters.stationId);
    const trends = shipmentRepo.dailyTrends(filters.stationId, 14);
    const stationBreakdown = shipmentRepo.stationBreakdown();

    const value = {
      todayDate: todayIso,
      appliedDate,
      availableDates,
      kpis,
      parcels: rows,
      pagination: {
        page: p,
        pageSize: ps,
        total,
        totalPages: Math.max(1, Math.ceil(total / ps))
      },
      pendingAssociates,
      associateSummary,
      trends,
      stationBreakdown
    };
    if (dashboardCache.size > 200) {
      const oldest = dashboardCache.keys().next().value;
      if (oldest !== undefined) dashboardCache.delete(oldest);
    }
    dashboardCache.set(cacheKey, { value, expiresAt: Date.now() + DASHBOARD_CACHE_TTL_MS });
    return value;
  }

  function extractRecordsFromUpload({ records, csvText, xlsxBase64 }) {
    if (Array.isArray(records)) return { rows: records, fileType: 'json' };
    if (typeof csvText === 'string' && csvText.trim()) {
      return { rows: parseMpdRows(csvText), fileType: 'csv' };
    }
    if (typeof xlsxBase64 === 'string' && xlsxBase64.trim()) {
      const cleaned = xlsxBase64.replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(cleaned, 'base64');
      const sheets = readXlsx(buf);
      if (!sheets.length) throw new BadRequestError('XLSX workbook has no readable worksheets.');
      return { rows: mapTabularRowsToMpd(sheets[0].rows), fileType: 'xlsx' };
    }
    throw new BadRequestError('Provide records array, csvText, or xlsxBase64.');
  }

  function uploadMpd({ ctx, stationId, payload, ipAddress = '' }) {
    const station = stationRepo.findById(stationId);
    if (!station) throw new NotFoundError('Target station not found.');

    const { rows, fileType } = extractRecordsFromUpload(payload);
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new BadRequestError('Uploaded file contains no valid shipment rows.');
    }
    if (rows.length > 25000) {
      throw new BadRequestError('Maximum 25,000 rows per upload batch.');
    }

    const todayIso = getTodayIso(new Date(), config.defaultTimezone);
    const nowIso = new Date().toISOString();
    const batchId = generateId('MPD');
    const fileName = sanitizeText(payload.fileName, 160) || `upload.${fileType}`;

    let added = 0;
    let duplicatesSkipped = 0;
    let invalidCount = 0;
    const seenInBatch = new Set();

    runInTransaction(db, () => {
      uploadBatchRepo.create({
        id: batchId,
        stationId,
        uploadedBy: ctx.user.id,
        fileName,
        fileType,
        totalRows: rows.length,
        addedCount: 0,
        duplicateCount: 0,
        invalidCount: 0,
        uploadDate: todayIso,
        createdAt: nowIso
      });

      for (const r of rows) {
        const rawTid = sanitizeText(r?.trackingId || r?.awb || r?.waybill, 100);
        const normTid = normalizeTrackingId(rawTid);
        if (!normTid) {
          invalidCount++;
          continue;
        }
        if (seenInBatch.has(normTid)) {
          duplicatesSkipped++;
          continue;
        }
        seenInBatch.add(normTid);

        const amt = validateAmount(r.amount);
        if (amt === null) {
          invalidCount++;
          continue;
        }

        const recordDate = isStrictIsoDate(r.recordDate) ? r.recordDate : todayIso;
        const statusCandidate = r.btsStatus ? validateBtsStatus(r.btsStatus) : 'Pending';
        const inserted = shipmentRepo.insertOrIgnore({
          id: generateId('SHP'),
          trackingId: rawTid,
          normalizedTrackingId: normTid,
          stationId,
          uploadBatchId: batchId,
          associateName: sanitizeText(r.associateName, 120) || 'Unassigned',
          associateId: sanitizeText(r.associateId, 64) || 'N/A',
          supervisorName: sanitizeText(r.supervisorName, 120) || station.supervisorDefault || '',
          sellerName: sanitizeText(r.sellerName, 180),
          address: sanitizeText(r.address, 300),
          amount: amt,
          pickupStatus: sanitizeText(r.pickupStatus, 60) || 'Pickup Done',
          btsStatus: statusCandidate || 'Pending',
          recordDate,
          notes: sanitizeText(r.notes, 300),
          createdAt: nowIso,
          updatedAt: nowIso
        });
        if (inserted) added++;
        else duplicatesSkipped++;
      }

      db.prepare(`
        UPDATE upload_batches
        SET added_count = ?, duplicate_count = ?, invalid_count = ?
        WHERE id = ?
      `).run(added, duplicatesSkipped, invalidCount, batchId);
    });

    const autoArchive = archiveService.runArchive({
      ctx,
      stationId,
      triggerType: 'AUTO',
      ipAddress
    });

    auditService.log({
      actor: ctx.user,
      action: 'MPD_UPLOADED',
      entityType: 'upload_batch',
      entityId: batchId,
      stationId,
      ipAddress,
      metadata: { fileName, fileType, totalRows: rows.length, added, duplicatesSkipped, invalidCount, autoArchived: autoArchive.archivedCount },
      severity: 'INFO'
    });

    invalidateCache();

    return {
      batchId,
      added,
      duplicatesSkipped,
      invalidCount,
      uploadDate: todayIso,
      autoArchive
    };
  }

  function updateShipmentStatus({ ctx, id, status, notes, ipAddress = '' }) {
    const existing = shipmentRepo.findById(id);
    if (!existing) throw new NotFoundError('Shipment not found.');
    const nextStatus = validateBtsStatus(status);
    if (!nextStatus) throw new BadRequestError('Invalid BTS status.');
    const nowIso = new Date().toISOString();
    const scanTime = nextStatus === 'Pending' ? '' : (existing.scanTime || nowIso);
    shipmentRepo.updateStatus(id, nextStatus, sanitizeText(notes, 300), scanTime, nowIso);
    invalidateCache();

    auditService.log({
      actor: ctx.user,
      action: 'SHIPMENT_STATUS_UPDATED',
      entityType: 'shipment',
      entityId: id,
      stationId: existing.stationId,
      ipAddress,
      metadata: { trackingId: existing.trackingId, from: existing.btsStatus, to: nextStatus }
    });
    return shipmentRepo.findById(id);
  }

  function listUploadBatches(stationId) {
    return uploadBatchRepo.list(stationId);
  }

  return { getDashboardData, uploadMpd, updateShipmentStatus, listUploadBatches, invalidateCache };
}

module.exports = { createShipmentService };
