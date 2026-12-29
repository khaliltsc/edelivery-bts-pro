'use strict';
const { isCompletedStatus, computeCarryForward } = require('../utils/dates');

const SORT_ALLOWLIST = {
  trackingId: 's.tracking_id',
  associateName: 's.associate_name',
  associateId: 's.associate_id',
  sellerName: 's.seller_name',
  amount: 's.amount',
  btsStatus: 's.bts_status',
  scanTime: 's.scan_time',
  recordDate: 's.record_date',
  createdAt: 's.created_at'
};

function createShipmentRepo(db) {
  const stmts = {
    insertOrIgnore: db.prepare(`
      INSERT OR IGNORE INTO shipments (
        id, tracking_id, normalized_tracking_id, station_id, upload_batch_id,
        associate_name, associate_id, supervisor_name, seller_name, address,
        amount, pickup_status, bts_status, scan_time, scanned_by, scan_source,
        record_date, notes, is_archived, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', NULL, '', ?, ?, 0, ?, ?)
    `),
    findByStationAndNorm: db.prepare(`
      SELECT * FROM shipments WHERE station_id = ? AND normalized_tracking_id = ?
    `),
    findByNormAny: db.prepare(`
      SELECT * FROM shipments WHERE normalized_tracking_id = ? AND is_archived = 0 LIMIT 1
    `),
    findById: db.prepare(`
      SELECT s.*, st.name AS station_name
      FROM shipments s
      JOIN stations st ON st.id = s.station_id
      WHERE s.id = ?
    `),
    updateScan: db.prepare(`
      UPDATE shipments
      SET bts_status = ?, scan_time = ?, scanned_by = ?, scan_source = ?, notes = ?, updated_at = ?
      WHERE id = ?
    `),
    updateStatus: db.prepare(`
      UPDATE shipments
      SET bts_status = ?, notes = ?, scan_time = ?, updated_at = ?
      WHERE id = ?
    `),
    countActiveByStation: db.prepare(`
      SELECT COUNT(*) AS cnt FROM shipments WHERE station_id = ? AND is_archived = 0
    `),
    availableDates: db.prepare(`
      SELECT DISTINCT record_date AS d
      FROM shipments
      WHERE (? = 'ALL' OR station_id = ?) AND is_archived = 0
      ORDER BY record_date DESC
    `),
    oldestCompletedIds: db.prepare(`
      SELECT id, record_date FROM shipments
      WHERE station_id = ? AND is_archived = 0
        AND bts_status IN ('BTS Done', 'Fallback Resolved', 'Returned')
      ORDER BY record_date ASC, created_at ASC
      LIMIT ?
    `),
    markArchived: db.prepare(`
      UPDATE shipments SET is_archived = 1, archive_batch_id = ?, updated_at = ? WHERE id = ?
    `),
    restoreByBatch: db.prepare(`
      UPDATE shipments SET is_archived = 0, archive_batch_id = NULL, updated_at = ? WHERE archive_batch_id = ?
    `)
  };

  function buildWhere({ stationId, date, status, search, associateId, includeArchived = false }) {
    const where = [];
    const params = [];
    if (!includeArchived) where.push('s.is_archived = 0');
    if (stationId && stationId !== 'ALL') {
      where.push('s.station_id = ?');
      params.push(stationId);
    }
    if (date && date !== 'ALL') {
      // Include exact date OR earlier carry-forward pending items!
      where.push('(s.record_date = ? OR (s.record_date < ? AND s.bts_status IN (\'Pending\', \'Exception\')))');
      params.push(date, date);
    }
    if (status && status !== 'ALL') {
      if (status === 'PENDING_GROUP') {
        where.push("s.bts_status IN ('Pending', 'Exception')");
      } else if (status === 'DONE_GROUP') {
        where.push("s.bts_status IN ('BTS Done', 'Fallback Resolved')");
      } else {
        where.push('s.bts_status = ?');
        params.push(status);
      }
    }
    if (associateId && associateId !== 'ALL') {
      where.push('UPPER(s.associate_id) = UPPER(?)');
      params.push(associateId);
    }
    if (search) {
      const like = `%${search}%`;
      where.push('(UPPER(s.tracking_id) LIKE UPPER(?) OR UPPER(s.seller_name) LIKE UPPER(?) OR UPPER(s.associate_name) LIKE UPPER(?) OR UPPER(s.associate_id) LIKE UPPER(?) OR UPPER(s.supervisor_name) LIKE UPPER(?))');
      params.push(like, like, like, like, like);
    }
    return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
  }

  function mapRow(r, activeDate) {
    return {
      id: r.id,
      trackingId: r.tracking_id,
      normalizedTrackingId: r.normalized_tracking_id,
      stationId: r.station_id,
      stationName: r.station_name || '',
      associateName: r.associate_name,
      associateId: r.associate_id,
      supervisorName: r.supervisor_name,
      sellerName: r.seller_name,
      address: r.address,
      amount: Number(r.amount || 0),
      pickupStatus: r.pickup_status,
      btsStatus: r.bts_status,
      scanTime: r.scan_time,
      scanSource: r.scan_source,
      recordDate: r.record_date,
      notes: r.notes,
      isArchived: Boolean(r.is_archived),
      isCarryForward: computeCarryForward(r.record_date, activeDate),
      createdAt: r.created_at,
      updatedAt: r.updated_at
    };
  }

  return {
    insertOrIgnore: (row) => {
      const info = stmts.insertOrIgnore.run(
        row.id, row.trackingId, row.normalizedTrackingId, row.stationId, row.uploadBatchId || null,
        row.associateName, row.associateId, row.supervisorName || '', row.sellerName || '',
        row.address || '', row.amount, row.pickupStatus || 'Pickup Done',
        row.btsStatus || 'Pending', row.recordDate, row.notes || '', row.createdAt, row.updatedAt
      );
      return Number(info.changes) > 0;
    },
    findByStationAndNorm: (stationId, norm) => stmts.findByStationAndNorm.get(stationId, norm) || null,
    findByNormAny: (norm) => stmts.findByNormAny.get(norm) || null,
    findById: (id) => {
      const r = stmts.findById.get(id);
      return r ? mapRow(r, 'ALL') : null;
    },
    updateScan: (id, btsStatus, scanTime, scannedBy, scanSource, notes, updatedAt) => {
      stmts.updateScan.run(btsStatus, scanTime, scannedBy, scanSource, notes || '', updatedAt, id);
    },
    updateStatus: (id, btsStatus, notes, scanTime, updatedAt) => {
      stmts.updateStatus.run(btsStatus, notes || '', scanTime || '', updatedAt, id);
    },
    countActiveByStation: (stationId) => stmts.countActiveByStation.get(stationId).cnt,
    availableDates: (stationId) => stmts.availableDates.all(stationId || 'ALL', stationId || 'ALL').map((r) => r.d),
    oldestCompletedIds: (stationId, limit) => stmts.oldestCompletedIds.all(stationId, limit),
    markArchived: (id, batchId, nowIso) => stmts.markArchived.run(batchId, nowIso, id),
    restoreByBatch: (batchId, nowIso) => stmts.restoreByBatch.run(nowIso, batchId).changes,
    query: (filters = {}) => {
      const { clause, params } = buildWhere(filters);
      const sortCol = SORT_ALLOWLIST[filters.sortBy] || 's.created_at';
      const sortDir = String(filters.sortDir || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
      const limit = Math.min(10000, Math.max(1, Number(filters.limit) || 50));
      const offset = Math.max(0, Number(filters.offset) || 0);

      const total = db.prepare(`SELECT COUNT(*) AS cnt FROM shipments s ${clause}`).get(...params).cnt;
      const rows = db.prepare(`
        SELECT s.*, st.name AS station_name
        FROM shipments s
        JOIN stations st ON st.id = s.station_id
        ${clause}
        ORDER BY ${sortCol} ${sortDir}, s.id DESC
        LIMIT ? OFFSET ?
      `).all(...params, limit, offset);
      return {
        total,
        rows: rows.map((r) => mapRow(r, filters.date || 'ALL'))
      };
    },
    aggregateKpis: (filters = {}) => {
      const { clause, params } = buildWhere({ ...filters, status: 'ALL' });
      const activeDate = filters.date && filters.date !== 'ALL' ? filters.date : null;
      const agg = db.prepare(`
        SELECT
          COUNT(*) AS totalCount,
          COALESCE(SUM(s.amount), 0) AS totalValue,
          COALESCE(SUM(CASE WHEN s.bts_status IN ('BTS Done', 'Fallback Resolved') THEN 1 ELSE 0 END), 0) AS doneCount,
          COALESCE(SUM(CASE WHEN s.bts_status NOT IN ('BTS Done', 'Fallback Resolved') THEN 1 ELSE 0 END), 0) AS pendingCount,
          COALESCE(SUM(CASE WHEN s.bts_status NOT IN ('BTS Done', 'Fallback Resolved') THEN s.amount ELSE 0 END), 0) AS pendingValue,
          COALESCE(SUM(CASE WHEN s.bts_status = 'Fallback Resolved' THEN 1 ELSE 0 END), 0) AS fallbackCount,
          COALESCE(SUM(CASE WHEN s.bts_status = 'Exception' THEN 1 ELSE 0 END), 0) AS exceptionCount,
          COALESCE(SUM(CASE WHEN ? IS NULL OR s.record_date = ? THEN 1 ELSE 0 END), 0) AS freshCount,
          COALESCE(SUM(CASE WHEN ? IS NULL OR s.record_date = ? THEN s.amount ELSE 0 END), 0) AS freshValue,
          COALESCE(SUM(CASE WHEN ? IS NOT NULL AND s.record_date < ? AND s.bts_status NOT IN ('BTS Done', 'Fallback Resolved') THEN 1 ELSE 0 END), 0) AS carryForwardCount
        FROM shipments s ${clause}
      `).get(activeDate, activeDate, activeDate, activeDate, activeDate, activeDate, ...params);

      const totalCount = Number(agg.totalCount || 0);
      const doneCount = Number(agg.doneCount || 0);
      return {
        freshCount: Number(agg.freshCount || 0),
        freshValue: Math.round(Number(agg.freshValue || 0) * 100) / 100,
        carryForwardCount: Number(agg.carryForwardCount || 0),
        totalActive: totalCount,
        totalValue: Math.round(Number(agg.totalValue || 0) * 100) / 100,
        btsDone: doneCount,
        btsRate: totalCount > 0 ? Number(((doneCount / totalCount) * 100).toFixed(1)) : 0,
        pendingCount: Number(agg.pendingCount || 0),
        pendingValue: Math.round(Number(agg.pendingValue || 0) * 100) / 100,
        fallbackCount: Number(agg.fallbackCount || 0),
        exceptionCount: Number(agg.exceptionCount || 0)
      };
    },
    associateSummary: (filters = {}) => {
      const { clause, params } = buildWhere(filters);
      const rows = db.prepare(`
        SELECT
          s.associate_name AS name,
          s.associate_id AS id,
          s.supervisor_name AS supervisorName,
          st.name AS stationName,
          COUNT(*) AS totalCount,
          COALESCE(SUM(CASE WHEN s.bts_status IN ('BTS Done', 'Fallback Resolved') THEN 1 ELSE 0 END), 0) AS doneCount,
          COALESCE(SUM(CASE WHEN s.bts_status NOT IN ('BTS Done', 'Fallback Resolved') THEN 1 ELSE 0 END), 0) AS pendingCount,
          COALESCE(SUM(CASE WHEN s.bts_status NOT IN ('BTS Done', 'Fallback Resolved') THEN s.amount ELSE 0 END), 0) AS pendingValue,
          COALESCE(SUM(s.amount), 0) AS totalValue
        FROM shipments s
        JOIN stations st ON st.id = s.station_id
        ${clause}
        GROUP BY UPPER(s.associate_name), UPPER(s.associate_id), st.name
        ORDER BY pendingCount DESC, totalCount DESC
      `).all(...params);
      return rows.map((r) => ({
        name: r.name || 'Unassigned',
        id: r.id || 'N/A',
        supervisorName: r.supervisorName || '',
        stationName: r.stationName || '',
        totalCount: Number(r.totalCount || 0),
        doneCount: Number(r.doneCount || 0),
        pendingCount: Number(r.pendingCount || 0),
        pendingValue: Math.round(Number(r.pendingValue || 0) * 100) / 100,
        totalValue: Math.round(Number(r.totalValue || 0) * 100) / 100,
        cleared: Number(r.pendingCount || 0) === 0
      }));
    },
    dailyTrends: (stationId, days = 14) => {
      const rows = db.prepare(`
        SELECT
          record_date AS date,
          COUNT(*) AS total,
          COALESCE(SUM(CASE WHEN bts_status IN ('BTS Done', 'Fallback Resolved') THEN 1 ELSE 0 END), 0) AS done,
          COALESCE(SUM(CASE WHEN bts_status NOT IN ('BTS Done', 'Fallback Resolved') THEN 1 ELSE 0 END), 0) AS pending,
          COALESCE(SUM(amount), 0) AS value
        FROM shipments
        WHERE (? = 'ALL' OR station_id = ?) AND is_archived = 0
        GROUP BY record_date
        ORDER BY record_date DESC
        LIMIT ?
      `).all(stationId || 'ALL', stationId || 'ALL', days);
      return rows.reverse();
    },
    stationBreakdown: () => {
      return db.prepare(`
        SELECT
          st.id AS stationId,
          st.name AS stationName,
          COUNT(s.id) AS total,
          COALESCE(SUM(CASE WHEN s.bts_status IN ('BTS Done', 'Fallback Resolved') THEN 1 ELSE 0 END), 0) AS done,
          COALESCE(SUM(CASE WHEN s.bts_status NOT IN ('BTS Done', 'Fallback Resolved') THEN 1 ELSE 0 END), 0) AS pending,
          COALESCE(SUM(s.amount), 0) AS value
        FROM stations st
        LEFT JOIN shipments s ON s.station_id = st.id AND s.is_archived = 0
        WHERE st.is_active = 1
        GROUP BY st.id, st.name
        ORDER BY pending DESC, total DESC
      `).all();
    },
    isCompletedStatus
  };
}

module.exports = { createShipmentRepo };
