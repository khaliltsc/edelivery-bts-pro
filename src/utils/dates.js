'use strict';

function getTodayIso(date = new Date(), timeZone = 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return `${y}-${m}-${d}`;
}

function formatIstTimestamp(date = new Date(), timeZone = 'Asia/Kolkata') {
  return date.toLocaleString('en-IN', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
}

function isCompletedStatus(statusVal) {
  const u = String(statusVal || '').trim().toUpperCase();
  if (!u || u === 'PENDING' || u === 'EXCEPTION' || u === 'RETURNED') return false;
  return (
    u.includes('DONE') ||
    u.includes('VERIFIED') ||
    u.includes('RESOLVED') ||
    u.includes('LOGGED') ||
    u.includes('SCANNED')
  );
}

function computeCarryForward(recordDate, activeDate) {
  if (!activeDate || activeDate === 'ALL') return false;
  if (!recordDate) return false;
  return String(recordDate) < String(activeDate);
}

module.exports = {
  getTodayIso,
  formatIstTimestamp,
  isCompletedStatus,
  computeCarryForward
};
