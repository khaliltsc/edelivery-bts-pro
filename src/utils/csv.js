'use strict';
const { sanitizeText, validateAmount } = require('./validation');

function neutralizeFormula(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') return String(val);
  const s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) {
    return "'" + s;
  }
  return s;
}

function parseCsv(input) {
  const text = String(input || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  return rows;
}

function escapeCsvCell(val) {
  const safe = neutralizeFormula(val);
  return '"' + safe.replace(/"/g, '""') + '"';
}

function stringifyCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(r.map(escapeCsvCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

function mapTabularRowsToMpd(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return [];
  const headers = rows[0].map((h) => String(h || '').trim().toLowerCase());

  const findIdx = (predicate) => headers.findIndex(predicate);
  const tidIdx = findIdx((h) => h.includes('tracking') || h.includes('awb') || h.includes('waybill') || h.includes('barcode'));
  const assocNameIdx = findIdx((h) => (h.includes('associate') || h.includes('driver') || h === 'da' || h.includes('da name')) && !h.includes('id'));
  const assocIdIdx = findIdx((h) => (h.includes('associate') || h.includes('driver') || h.includes('da')) && h.includes('id'));
  const supervisorIdx = findIdx((h) => h.includes('supervisor') || h.includes('sup'));
  const sellerIdx = findIdx((h) => h.includes('seller') || h.includes('merchant') || h.includes('shipper'));
  const addrIdx = findIdx((h) => h.includes('address') || h.includes('location'));
  const amtIdx = findIdx((h) => h.includes('amount') || h.includes('value') || h.includes('cod') || h.includes('price'));
  const pickupIdx = findIdx((h) => h.includes('pickup') && h.includes('status'));
  const statusIdx = findIdx((h) => h.includes('bts') && h.includes('status'));
  const dateIdx = findIdx((h) => h.includes('date'));

  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    if (!Array.isArray(cols)) continue;
    const rawTid = cols[tidIdx >= 0 ? tidIdx : 0];
    const trackingId = sanitizeText(rawTid, 100);
    if (!trackingId) continue;

    const amt = amtIdx >= 0 ? validateAmount(cols[amtIdx]) : 0;
    out.push({
      trackingId,
      associateName: assocNameIdx >= 0 ? (sanitizeText(cols[assocNameIdx], 120) || 'Unassigned') : 'Unassigned',
      associateId: assocIdIdx >= 0 ? (sanitizeText(cols[assocIdIdx], 64) || 'N/A') : 'N/A',
      supervisorName: supervisorIdx >= 0 ? sanitizeText(cols[supervisorIdx], 120) : '',
      sellerName: sellerIdx >= 0 ? sanitizeText(cols[sellerIdx], 180) : '',
      address: addrIdx >= 0 ? sanitizeText(cols[addrIdx], 300) : '',
      amount: amt === null ? 0 : amt,
      pickupStatus: pickupIdx >= 0 ? (sanitizeText(cols[pickupIdx], 60) || 'Pickup Done') : 'Pickup Done',
      btsStatus: statusIdx >= 0 ? sanitizeText(cols[statusIdx], 40) : '',
      recordDate: dateIdx >= 0 ? sanitizeText(cols[dateIdx], 20) : ''
    });
  }
  return out;
}

function parseMpdRows(csvText) {
  return mapTabularRowsToMpd(parseCsv(csvText));
}

module.exports = {
  neutralizeFormula,
  parseCsv,
  stringifyCsv,
  mapTabularRowsToMpd,
  parseMpdRows
};
