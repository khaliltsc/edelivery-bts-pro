'use strict';

const VALID_ROLES = ['MasterAdmin', 'SuperAdmin', 'Admin', 'SubAdmin', 'Scanner', 'DA'];
const VALID_BTS_STATUSES = ['Pending', 'BTS Done', 'Fallback Resolved', 'Exception', 'Returned'];

function normalizeTrackingId(val) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/[\s\r\n\-]+/g, '').trim().toUpperCase();
}

function isStrictIsoDate(val) {
  const s = String(val || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function sanitizeText(val, maxLen = 255) {
  if (val === null || val === undefined) return '';
  const cleaned = String(val).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

function validateUsername(val) {
  const u = sanitizeText(val, 64);
  if (u.length < 3 || u.length > 50) {
    return { ok: false, error: 'Username must be between 3 and 50 characters.' };
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(u)) {
    return { ok: false, error: 'Username may contain only letters, numbers, dot, underscore, and hyphen.' };
  }
  return { ok: true, value: u };
}

function validatePasswordPolicy(val) {
  if (typeof val !== 'string') {
    return { ok: false, error: 'Password is required.' };
  }
  if (val.length < 8 || val.length > 128) {
    return { ok: false, error: 'Password must be between 8 and 128 characters.' };
  }
  const hasLetter = /[A-Za-z]/.test(val);
  const hasDigit = /\d/.test(val);
  if (!hasLetter || !hasDigit) {
    return { ok: false, error: 'Password must contain at least one letter and one number.' };
  }
  return { ok: true, value: val };
}

function validateAmount(val) {
  if (val === null || val === undefined || val === '') return 0;
  const cleaned = typeof val === 'string' ? val.replace(/[₹,\s]/g, '') : val;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0 || num > 100000000) return null;
  return Math.round(num * 100) / 100;
}

function validateRole(val) {
  const needle = String(val || '').trim().toLowerCase();
  return VALID_ROLES.find((r) => r.toLowerCase() === needle) || null;
}

function validateBtsStatus(val) {
  const needle = String(val || '').trim().toLowerCase();
  return VALID_BTS_STATUSES.find((s) => s.toLowerCase() === needle) || null;
}

function validateStationName(val) {
  const s = sanitizeText(val, 100);
  if (s.length < 2 || s.length > 100) {
    return { ok: false, error: 'Station name must be between 2 and 100 characters.' };
  }
  return { ok: true, value: s };
}

function validateStationCode(name) {
  const cleaned = sanitizeText(name, 60)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'STATION';
}

function validateImageMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 3) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf.length >= 8 &&
      buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
      buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF....WEBP
  if (buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function mimeToExtension(mime) {
  if (mime === 'image/png') return '.png';
  if (mime === 'image/jpeg') return '.jpg';
  if (mime === 'image/webp') return '.webp';
  return '.bin';
}

function clampPagination(page, pageSize, maxSize = 200) {
  const p = Math.max(1, Number.parseInt(page, 10) || 1);
  const ps = Math.min(maxSize, Math.max(1, Number.parseInt(pageSize, 10) || 50));
  return { page: p, pageSize: ps, offset: (p - 1) * ps };
}

module.exports = {
  VALID_ROLES,
  VALID_BTS_STATUSES,
  normalizeTrackingId,
  isStrictIsoDate,
  sanitizeText,
  validateUsername,
  validatePasswordPolicy,
  validateAmount,
  validateRole,
  validateBtsStatus,
  validateStationName,
  validateStationCode,
  validateImageMagicBytes,
  mimeToExtension,
  clampPagination
};
