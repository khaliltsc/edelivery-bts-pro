import { apiRequest } from './api.js';
import { state } from './state.js';
import { el, clearNode, statusBadge, showToast } from './ui.js';

const QUEUE_KEY_PREFIX = 'ed_bts_offline_queue_v2:';
const COOLDOWN_MS = 180;
const DEBOUNCE_MS = 220;

let syncTimer = null;
let isSyncing = false;
let lastCode = '';
let lastAt = 0;
let onRefreshDashboard = null;

function getQueueKey() {
  const uid = state.user?.id || 'anonymous';
  return `${QUEUE_KEY_PREFIX}${uid}`;
}

function uuid() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'scan_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
}

export function loadQueue() {
  try {
    const raw = localStorage.getItem(getQueueKey());
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveQueue(list) {
  try {
    localStorage.setItem(getQueueKey(), JSON.stringify(list));
  } catch {
    showToast('Unable to persist offline queue in browser storage.', 'warn');
  }
}

export function clearQueue() {
  try {
    localStorage.removeItem(getQueueKey());
  } catch { /* ignore */ }
  renderQueue();
}

function playBeep(ok) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = ok ? 920 : 310;
    osc.type = ok ? 'sine' : 'square';
    gain.gain.value = 0.05;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.09 : 0.18));
    setTimeout(() => ctx.close().catch(() => {}), 250);
  } catch { /* audio optional */ }
}

function setSyncPill(text, isErr = false) {
  const pill = document.getElementById('syncStatusPill');
  if (!pill) return;
  pill.textContent = text;
  pill.className = `badge ${isErr ? 'badge-danger' : 'badge-success'}`;
}

export function renderQueue() {
  const q = loadQueue();
  const badge = document.getElementById('queueCountBadge');
  if (badge) badge.textContent = String(q.length);
  const box = document.getElementById('offlineQueueList');
  if (!box) return;
  clearNode(box);
  if (q.length === 0) {
    box.appendChild(el('div', { className: 'muted-sm', textContent: 'All scans synced. Queue is empty.' }));
    return;
  }
  for (const item of q.slice().reverse()) {
    box.appendChild(el('div', { className: 'stream-item' }, [
      el('div', {}, [
        el('strong', { textContent: item.code }),
        el('div', { className: 'muted-sm', textContent: item.offlineTime || '' })
      ]),
      el('span', { className: 'badge badge-warn', textContent: item.isFallback ? 'Fallback Queued' : 'Queued' })
    ]));
  }
}

export async function refreshRecentScans() {
  const box = document.getElementById('recentScanList');
  if (!box) return;
  const q = state.activeStationId && state.activeStationId !== 'ALL'
    ? `?stationId=${encodeURIComponent(state.activeStationId)}`
    : '';
  const res = await apiRequest(`/api/v1/scans/recent${q}`);
  clearNode(box);
  if (!res.success || !Array.isArray(res.events) || res.events.length === 0) {
    box.appendChild(el('div', { className: 'muted-sm', textContent: 'No scan events recorded yet.' }));
    return;
  }
  for (const ev of res.events) {
    box.appendChild(el('div', { className: 'stream-item' }, [
      el('div', {}, [
        el('strong', { textContent: ev.trackingId }),
        el('div', { className: 'muted-sm', textContent: `${ev.scannedByUsername || 'user'} · ${ev.clientScanTime || ev.serverScanTime}` })
      ]),
      ev.matched ? statusBadge(ev.newStatus) : el('span', { className: 'badge badge-danger', textContent: 'UNMATCHED' })
    ]));
  }
}

export async function flushQueue(refreshAfter = true) {
  if (isSyncing) return;
  const queue = loadQueue();
  if (queue.length === 0) {
    setSyncPill('● Online');
    renderQueue();
    return;
  }
  isSyncing = true;
  const batch = queue.slice(0, 200);
  setSyncPill(`Syncing ${batch.length}...`);
  try {
    const res = await apiRequest('/api/v1/scans/sync', {
      method: 'POST',
      body: {
        stationId: state.activeStationId,
        scans: batch
      }
    });
    if (!res.success) {
      setSyncPill(`Sync pending (${queue.length})`, true);
      showToast(res.error || 'Sync failed — scans kept safely in queue.', 'warn');
      return;
    }

    // Remove ONLY explicitly acknowledged idempotency keys (prevents race-condition data loss!)
    const ackSet = new Set(Array.isArray(res.acknowledgedIds) ? res.acknowledgedIds : []);
    const remaining = loadQueue().filter((item) => !ackSet.has(item.idempotencyKey));
    saveQueue(remaining);
    renderQueue();

    if (remaining.length === 0) setSyncPill('● Online');
    else setSyncPill(`● Online (${remaining.length} queued)`);

    const banner = document.getElementById('scanFeedbackBanner');
    if (banner) {
      banner.className = `scan-banner ${res.unmatched > 0 ? 'warn' : 'ok'}`;
      banner.textContent = `Synced: ${res.updated || 0} updated · ${res.skippedDuplicate || 0} duplicate ack · ${res.unmatched || 0} unmatched`;
    }
    if (refreshAfter && onRefreshDashboard) await onRefreshDashboard();
    await refreshRecentScans();
  } finally {
    isSyncing = false;
  }
}

function enqueueScan(rawCode, isFallback) {
  const cleanCode = String(rawCode || '').replace(/[\s\r\n-]+/g, '').trim().toUpperCase();
  if (!cleanCode) return;
  const now = Date.now();
  if (cleanCode === lastCode && (now - lastAt) < COOLDOWN_MS) return;
  lastCode = cleanCode;
  lastAt = now;

  const entry = {
    idempotencyKey: uuid(),
    code: cleanCode,
    isFallback: Boolean(isFallback),
    offlineTime: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
    preferredStationId: state.activeStationId !== 'ALL' ? state.activeStationId : (state.user?.stationId || ''),
    source: 'web_scanner'
  };

  const q = loadQueue();
  q.push(entry);
  saveQueue(q);
  renderQueue();
  playBeep(true);

  const banner = document.getElementById('scanFeedbackBanner');
  if (banner) {
    banner.className = 'scan-banner ok';
    banner.textContent = `Queued ${cleanCode}${isFallback ? ' (Fallback)' : ''} — syncing...`;
  }
  setSyncPill(`● Queued (${q.length})`);

  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => flushQueue(true), DEBOUNCE_MS);
}

export function initScanner(refreshCb) {
  onRefreshDashboard = refreshCb;
  const form = document.getElementById('scannerForm');
  const inp = document.getElementById('manualBarcodeInput');
  const fallback = document.getElementById('fallbackToggle');

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = inp.value;
    inp.value = '';
    if (val && val.trim()) enqueueScan(val, fallback?.checked);
    inp.focus();
  });

  document.getElementById('btnFlushQueue')?.addEventListener('click', () => flushQueue(true));
  document.getElementById('btnRefreshScans')?.addEventListener('click', refreshRecentScans);

  window.addEventListener('online', () => {
    setSyncPill('● Online');
    if (loadQueue().length > 0) flushQueue(true);
  });
  window.addEventListener('offline', () => setSyncPill('● Offline', true));
  window.addEventListener('beforeunload', (e) => {
    if (loadQueue().length > 0) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  renderQueue();
}
