import { apiRequest } from './api.js';
import { state, canUploadPhoto } from './state.js';
import { el, clearNode, formatInr, showToast } from './ui.js';

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

export async function refreshPhotos() {
  const grid = document.getElementById('photoGalleryGrid');
  if (!grid) return;
  const q = state.activeStationId && state.activeStationId !== 'ALL'
    ? `?stationId=${encodeURIComponent(state.activeStationId)}`
    : '';
  const res = await apiRequest(`/api/v1/photos${q}`);
  clearNode(grid);
  if (!res.success || !Array.isArray(res.photos) || res.photos.length === 0) {
    grid.appendChild(el('div', { className: 'muted-sm', textContent: 'No photo proofs uploaded yet.' }));
    return;
  }

  for (const p of res.photos) {
    const imgUrl = `/api/v1/photos/${encodeURIComponent(p.id)}/file`;
    const card = el('button', {
      type: 'button',
      className: 'photo-card',
      onClick: () => openPreview(p, imgUrl)
    }, [
      el('img', { src: imgUrl, alt: `Proof for ${p.trackingId}`, loading: 'lazy' }),
      el('div', { className: 'photo-card-body' }, [
        el('strong', { textContent: p.trackingId }),
        el('div', { className: 'muted-sm', textContent: `${p.sellerName || 'N/A'} · ${formatInr(p.amount)}` }),
        el('div', { className: 'muted-sm', textContent: `By ${p.uploadedByUsername || 'user'}` })
      ])
    ]);
    grid.appendChild(card);
  }
}

function openPreview(p, imgUrl) {
  const dialog = document.getElementById('photoPreviewDialog');
  document.getElementById('photoPreviewTitle').textContent = `Photo Proof — ${p.trackingId}`;
  const body = document.getElementById('photoPreviewBody');
  clearNode(body);
  body.appendChild(el('img', { src: imgUrl, alt: `Full proof for ${p.trackingId}` }));
  body.appendChild(el('div', { className: 'muted-sm', textContent: `Station: ${p.stationName} · Seller: ${p.sellerName || 'N/A'} · Amount: ${formatInr(p.amount)}` }));
  if (p.remarks) body.appendChild(el('div', { className: 'photo-remarks', textContent: `Remarks: ${p.remarks}` }));
  dialog.showModal();
}

export function initPhotos() {
  document.getElementById('photoPreviewClose')?.addEventListener('click', () => {
    document.getElementById('photoPreviewDialog')?.close();
  });
  document.getElementById('btnRefreshPhotos')?.addEventListener('click', refreshPhotos);

  const form = document.getElementById('photoUploadForm');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!canUploadPhoto()) return showToast('Your role cannot upload photo proofs.', 'error');
    const file = document.getElementById('phFile').files?.[0];
    if (!file) return showToast('Select an image file first.', 'warn');
    if (file.size > 5 * 1024 * 1024) return showToast('Image exceeds 5 MB limit.', 'error');
    const stationId = state.activeStationId !== 'ALL' ? state.activeStationId : state.stations[0]?.id;
    if (!stationId) return showToast('Select a specific station first.', 'warn');

    const btn = document.getElementById('btnUploadPhoto');
    btn.disabled = true;
    try {
      const imageBase64 = await readFileAsDataUrl(file);
      const res = await apiRequest('/api/v1/photos', {
        method: 'POST',
        body: {
          stationId,
          trackingId: document.getElementById('phTrackingId').value.trim(),
          sellerName: document.getElementById('phSellerName').value.trim(),
          amount: document.getElementById('phAmount').value,
          address: document.getElementById('phAddress').value.trim(),
          remarks: document.getElementById('phRemarks').value.trim(),
          fileName: file.name,
          imageBase64
        }
      });
      if (!res.success) return showToast(res.error || 'Photo upload failed.', 'error');
      form.reset();
      showToast(`Photo proof uploaded for ${res.photo.trackingId}.`, 'success');
      await refreshPhotos();
    } catch (err) {
      showToast(err?.message || 'Upload error.', 'error');
    } finally {
      btn.disabled = false;
    }
  });
}
