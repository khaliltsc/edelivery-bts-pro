'use strict';
const { stringifyCsv } = require('../utils/csv');
const { buildXlsx } = require('../utils/xlsx');
const { getTodayIso } = require('../utils/dates');
const { isStrictIsoDate } = require('../utils/validation');

function createReportService({ shipmentRepo, auditService, config }) {
  function resolveDate(date) {
    if (date === 'ALL') return 'ALL';
    return isStrictIsoDate(date) ? date : getTodayIso(new Date(), config.defaultTimezone);
  }

  function buildEodSummary({ stationId, stationName, date }) {
    const appliedDate = resolveDate(date);
    const filters = { stationId: stationId || 'ALL', date: appliedDate, status: 'ALL', limit: 10000, offset: 0 };
    const kpis = shipmentRepo.aggregateKpis(filters);
    const assocSummary = shipmentRepo.associateSummary(filters);
    const pendingRows = shipmentRepo.query({ ...filters, status: 'PENDING_GROUP', limit: 50 }).rows;

    const lines = [];
    lines.push(`eDelivery BTS Pro — EOD Summary`);
    lines.push(`Station: ${stationName || stationId || 'ALL'}`);
    lines.push(`Date: ${appliedDate}`);
    lines.push(`Total Loaded: ${kpis.totalActive} (₹${kpis.totalValue.toLocaleString('en-IN')})`);
    lines.push(`Fresh Pickup: ${kpis.freshCount} | Carry-Fwd Pending: ${kpis.carryForwardCount}`);
    lines.push(`BTS Verified: ${kpis.btsDone} (${kpis.btsRate}%)`);
    lines.push(`Pending BTS: ${kpis.pendingCount} | Risk Value: ₹${kpis.pendingValue.toLocaleString('en-IN')}`);
    lines.push('');

    const pendingAssoc = assocSummary.filter((a) => a.pendingCount > 0);
    if (pendingAssoc.length === 0) {
      lines.push('Gate-Pass Status: ALL CLEARED (0 Pending BTS)');
    } else {
      lines.push(`Pending Associate Breakdown (${pendingAssoc.length}):`);
      for (const a of pendingAssoc.slice(0, 20)) {
        lines.push(`- ${a.name} (${a.id}): ${a.pendingCount} pending | ₹${a.pendingValue.toLocaleString('en-IN')}`);
      }
      if (pendingRows.length > 0) {
        lines.push('');
        lines.push(`Top Pending AWBs (up to ${pendingRows.length}):`);
        for (const p of pendingRows.slice(0, 15)) {
          lines.push(`• ${p.trackingId} | ${p.sellerName || 'N/A'} | ₹${p.amount.toLocaleString('en-IN')}`);
        }
      }
    }

    return {
      date: appliedDate,
      stationId: stationId || 'ALL',
      kpis,
      associates: assocSummary,
      text: lines.join('\n')
    };
  }

  function exportReport({ ctx, stationId, date, status, search, format = 'xlsx', ipAddress = '' }) {
    const EXPORT_LIMIT = 10000;
    const appliedDate = resolveDate(date);
    const filters = {
      stationId: stationId || 'ALL',
      date: appliedDate,
      status: status || 'ALL',
      search: search || '',
      limit: EXPORT_LIMIT,
      offset: 0
    };
    const { total, rows } = shipmentRepo.query(filters);
    const truncated = Number(total) > rows.length;
    const assocSummary = shipmentRepo.associateSummary({ ...filters, status: 'ALL' });
    const pendingAssoc = assocSummary.filter((a) => a.pendingCount > 0);

    const shipHeaders = [
      'Tracking ID', 'Pickup Associate Name', 'Driver / Associate ID', 'Supervisor',
      'Seller Name', 'Address', 'Value (INR)', 'Pickup Status', 'BTS Status',
      'Scan Time', 'Upload Date', 'Station'
    ];
    const shipRows = rows.map((p) => [
      p.trackingId, p.associateName, p.associateId, p.supervisorName,
      p.sellerName, p.address, p.amount, p.pickupStatus, p.btsStatus,
      p.scanTime, p.recordDate, p.stationName
    ]);

    auditService.log({
      actor: ctx.user,
      action: 'REPORT_EXPORTED',
      entityType: 'report',
      stationId: stationId || 'ALL',
      ipAddress,
      metadata: { format, date: appliedDate, rowCount: rows.length, totalRows: total, truncated },
      severity: 'INFO'
    });

    const dateTag = appliedDate === 'ALL' ? 'ALL_DATES' : appliedDate;
    const meta = { truncated, totalRows: Number(total), limit: EXPORT_LIMIT };
    if (format === 'csv') {
      return {
        ...meta,
        contentType: 'text/csv; charset=utf-8',
        fileName: `eDelivery_BTS_${dateTag}.csv`,
        buffer: Buffer.from(stringifyCsv(shipHeaders, shipRows), 'utf8')
      };
    }

    const pendingHeaders = ['Pickup Associate Name', 'Driver / Associate ID', 'Supervisor', 'Pending Count', 'Pending Value (INR)'];
    const pendingRows = pendingAssoc.length > 0
      ? pendingAssoc.map((a) => [a.name, a.id, a.supervisorName, a.pendingCount, a.pendingValue])
      : [['No Pending BTS', '-', '-', 0, 0]];

    const daHeaders = ['Pickup Associate Name', 'Driver / Associate ID', 'Supervisor', 'Station', 'Total', 'BTS Done', 'Pending', 'Total Value (INR)', 'Gate-Pass Cleared'];
    const daRows = assocSummary.map((a) => [
      a.name, a.id, a.supervisorName, a.stationName, a.totalCount, a.doneCount, a.pendingCount, a.totalValue, a.cleared ? 'YES' : 'NO'
    ]);

    const xlsxBuf = buildXlsx([
      { name: 'All_Shipments', headers: shipHeaders, rows: shipRows },
      { name: 'Pending_Associates', headers: pendingHeaders, rows: pendingRows },
      { name: 'DA_Clearance', headers: daHeaders, rows: daRows }
    ]);

    return {
      ...meta,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: `eDelivery_BTS_${dateTag}.xlsx`,
      buffer: xlsxBuf
    };
  }

  return { buildEodSummary, exportReport };
}

module.exports = { createReportService };
