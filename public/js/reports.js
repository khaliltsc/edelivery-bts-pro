import { apiRequest } from './api.js';
import { state } from './state.js';
import { showToast, confirmAction } from './ui.js';

let onRefresh = null;

function buildQueryParams() {
  const params = new URLSearchParams();
  if (state.activeStationId) params.set('stationId', state.activeStationId);
  if (state.selectedDateIso) params.set('date', state.selectedDateIso);
  if (state.filters.status && state.filters.status !== 'ALL') params.set('status', state.filters.status);
  if (state.filters.search) params.set('search', state.filters.search);
  return params.toString();
}

export async function refreshEodSummary() {
  const box = document.getElementById('eodSummaryText');
  if (!box) return;
  const res = await apiRequest(`/api/v1/reports/eod?${buildQueryParams()}`);
  if (!res.success) {
    box.value = res.error || 'Unable to generate EOD summary.';
    return;
  }
  box.value = res.text || '';
}

async function downloadExport(format) {
  const qs = buildQueryParams();
  const res = await apiRequest(`/api/v1/reports/export?format=${encodeURIComponent(format)}&${qs}`, {
    expectBlob: true
  });
  if (!res.success) {
    showToast(res.error || 'Export failed.', 'error');
    return;
  }
  const url = URL.createObjectURL(res.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = res.fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Downloaded ${res.fileName}`, 'success');
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsText(file);
  });
}

export function initReports(refreshCb) {
  onRefresh = refreshCb;

  document.getElementById('btnExportXlsx')?.addEventListener('click', () => downloadExport('xlsx'));
  document.getElementById('btnExportCsv')?.addEventListener('click', () => downloadExport('csv'));
  document.getElementById('btnRefreshEod')?.addEventListener('click', refreshEodSummary);

  document.getElementById('btnCopyEod')?.addEventListener('click', async () => {
    const text = document.getElementById('eodSummaryText')?.value || '';
    if (!text) return showToast('No summary to copy.', 'warn');
    try {
      await navigator.clipboard.writeText(text);
      showToast('EOD summary copied to clipboard.', 'success');
    } catch {
      document.getElementById('eodSummaryText').select();
      showToast('Select text and press Ctrl+C to copy.', 'warn');
    }
  });

  document.getElementById('btnShareWhatsApp')?.addEventListener('click', () => {
    const text = document.getElementById('eodSummaryText')?.value || '';
    if (!text) return showToast('No summary available.', 'warn');
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  });

  document.getElementById('btnManualArchive')?.addEventListener('click', async () => {
    const targetStationId = state.activeStationId !== 'ALL' ? state.activeStationId : state.stations[0]?.id;
    if (!targetStationId) return showToast('Select a specific station before archiving.', 'warn');
    const ok = await confirmAction(
      'Run Manual Archive',
      'Archive oldest completed shipments (BTS Done / Fallback Resolved / Returned) for the selected station? Archived rows remain restorable from Admin → Archives.',
      'Run Archive'
    );
    if (!ok) return;
    const res = await apiRequest('/api/v1/archives/run', {
      method: 'POST',
      body: { stationId: targetStationId }
    });
    if (!res.success) return showToast(res.error || 'Archive failed.', 'error');
    const msg = res.archivedCount > 0
      ? `Archived ${res.archivedCount} rows into ${res.archiveTab}. Active remaining: ${res.remainingCount}.`
      : `No completed rows eligible for archival. Active rows: ${res.remainingCount}.`;
    showToast(msg, 'success', 5500);
    await onRefresh();
  });

  document.getElementById('mpdFileInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const targetStationId = state.activeStationId !== 'ALL' ? state.activeStationId : state.stations[0]?.id;
    if (!targetStationId) {
      e.target.value = '';
      return showToast('Select a specific target station before uploading MPD.', 'warn');
    }

    try {
      const lower = file.name.toLowerCase();
      let payload = { stationId: targetStationId, fileName: file.name };
      if (lower.endsWith('.xlsx')) {
        payload.xlsxBase64 = await readFileAsBase64(file);
      } else if (lower.endsWith('.csv')) {
        payload.csvText = await readFileAsText(file);
      } else if (lower.endsWith('.json')) {
        const parsed = JSON.parse(await readFileAsText(file));
        payload.records = Array.isArray(parsed) ? parsed : (parsed.records || []);
      } else {
        return showToast('Unsupported file type. Upload .xlsx, .csv, or .json.', 'error');
      }

      const res = await apiRequest('/api/v1/shipments/upload', { method: 'POST', body: payload });
      if (!res.success) return showToast(res.error || 'MPD upload failed.', 'error');
      const arcNote = res.autoArchive?.archivedCount > 0
        ? ` Auto-archived ${res.autoArchive.archivedCount} rows.`
        : '';
      showToast(
        `MPD imported: ${res.added} added, ${res.duplicatesSkipped} duplicates skipped, ${res.invalidCount} invalid.${arcNote}`,
        'success',
        6000
      );
      await onRefresh();
    } catch (err) {
      showToast(err?.message || 'Failed to parse upload file.', 'error');
    } finally {
      e.target.value = '';
    }
  });
}
