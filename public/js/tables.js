import { state, isAnyAdmin } from './state.js';
import { apiRequest } from './api.js';
import { el, clearNode, formatInr, formatCount, statusBadge, showToast } from './ui.js';

let onRefresh = null;

export function initTables(refreshCb) {
  onRefresh = refreshCb;
  const searchBox = document.getElementById('searchBox');
  let searchTimer = null;
  searchBox?.addEventListener('input', () => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.filters.search = searchBox.value.trim();
      state.pagination.page = 1;
      onRefresh();
    }, 220);
  });

  document.getElementById('statusFilter')?.addEventListener('change', (e) => {
    state.filters.status = e.target.value;
    state.pagination.page = 1;
    onRefresh();
  });

  document.getElementById('pageSizeSelect')?.addEventListener('change', (e) => {
    state.pagination.pageSize = Number.parseInt(e.target.value, 10) || 50;
    state.pagination.page = 1;
    onRefresh();
  });

  document.querySelectorAll('.sort-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const col = btn.dataset.sort;
      if (state.filters.sortBy === col) {
        state.filters.sortDir = state.filters.sortDir === 'ASC' ? 'DESC' : 'ASC';
      } else {
        state.filters.sortBy = col;
        state.filters.sortDir = 'ASC';
      }
      state.pagination.page = 1;
      onRefresh();
    });
  });

  document.getElementById('btnPrevPage')?.addEventListener('click', () => {
    if (state.pagination.page > 1) {
      state.pagination.page--;
      onRefresh();
    }
  });
  document.getElementById('btnNextPage')?.addEventListener('click', () => {
    if (state.pagination.page < state.pagination.totalPages) {
      state.pagination.page++;
      onRefresh();
    }
  });

  document.getElementById('daSearchInput')?.addEventListener('input', renderDaReportTable);

  // Status update dialog
  const dialog = document.getElementById('statusDialog');
  document.getElementById('statusDialogClose')?.addEventListener('click', () => dialog.close());
  document.getElementById('statusDialogCancel')?.addEventListener('click', () => dialog.close());
  document.getElementById('shipmentStatusForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('statusShipmentId').value;
    const status = document.getElementById('statusSelect').value;
    const notes = document.getElementById('statusNotes').value.trim();
    const res = await apiRequest(`/api/v1/shipments/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: { status, notes }
    });
    if (!res.success) {
      showToast(res.error || 'Failed to update status.', 'error');
      return;
    }
    dialog.close();
    showToast(`Shipment updated to ${status}.`, 'success');
    await onRefresh();
  });
}

function openStatusDialog(shipment) {
  document.getElementById('statusDialogTitle').textContent = `Update ${shipment.trackingId}`;
  document.getElementById('statusShipmentId').value = shipment.id;
  document.getElementById('statusSelect').value = shipment.btsStatus || 'Pending';
  document.getElementById('statusNotes').value = shipment.notes || '';
  document.getElementById('statusDialog').showModal();
}

export function renderPendingAssociates() {
  const list = state.pendingAssociates || [];
  document.getElementById('pendingAssocTitle').textContent =
    `Pending BTS — Pickup Associate Summary (${formatCount(list.length)} Associates)`;
  const tbody = document.getElementById('pendingAssocBody');
  clearNode(tbody);
  if (list.length === 0) {
    tbody.appendChild(el('tr', {}, [
      el('td', { colSpan: 5, className: 'empty-cell', textContent: 'All clear — zero pending shipments for this view.' })
    ]));
    return;
  }
  for (const a of list) {
    tbody.appendChild(el('tr', {}, [
      el('td', {}, [el('strong', { textContent: a.name })]),
      el('td', { textContent: a.id }),
      el('td', { textContent: a.supervisorName || '-' }),
      el('td', { className: 'text-danger-bold', textContent: formatCount(a.pendingCount) }),
      el('td', { textContent: formatInr(a.pendingValue) })
    ]));
  }
}

export function renderShipmentsTable() {
  const rows = state.parcels || [];
  const pag = state.pagination;
  document.getElementById('recordsHeaderTitle').textContent = `Shipment Records (${formatCount(pag.total)})`;
  document.getElementById('paginationInfo').textContent =
    `Page ${pag.page} of ${pag.totalPages} · Showing ${rows.length} of ${formatCount(pag.total)} records`;
  document.getElementById('btnPrevPage').disabled = pag.page <= 1;
  document.getElementById('btnNextPage').disabled = pag.page >= pag.totalPages;

  const tbody = document.getElementById('parcelsTableBody');
  clearNode(tbody);
  if (rows.length === 0) {
    tbody.appendChild(el('tr', {}, [
      el('td', { colSpan: 9, className: 'empty-cell', textContent: 'No shipments match your current filters.' })
    ]));
    return;
  }

  const canEdit = isAnyAdmin();
  for (const p of rows) {
    const cfBadge = p.isCarryForward ? el('span', { className: 'badge badge-info badge-cf', textContent: 'CF' }) : null;
    tbody.appendChild(el('tr', {}, [
      el('td', {}, [el('strong', { textContent: p.trackingId }), cfBadge]),
      el('td', { textContent: p.associateName }),
      el('td', { textContent: p.associateId }),
      el('td', { textContent: p.sellerName || '-' }),
      el('td', { textContent: formatInr(p.amount) }),
      el('td', {}, [statusBadge(p.btsStatus)]),
      el('td', { textContent: p.scanTime || '-' }),
      el('td', { textContent: p.recordDate || '-' }),
      el('td', {}, [
        canEdit
          ? el('button', { type: 'button', className: 'btn btn-sm', textContent: 'Update', onClick: () => openStatusDialog(p) })
          : el('span', { className: 'muted-sm', textContent: '—' })
      ])
    ]));
  }
}

export function renderDaReportTable() {
  const tbody = document.getElementById('daReportBody');
  if (!tbody) return;
  const q = (document.getElementById('daSearchInput')?.value || '').trim().toUpperCase();
  const rows = (state.associateSummary || []).filter((a) => {
    if (!q) return true;
    return (
      String(a.name).toUpperCase().includes(q) ||
      String(a.id).toUpperCase().includes(q) ||
      String(a.supervisorName || '').toUpperCase().includes(q)
    );
  });
  clearNode(tbody);
  if (rows.length === 0) {
    tbody.appendChild(el('tr', {}, [
      el('td', { colSpan: 9, className: 'empty-cell', textContent: 'No associate records found.' })
    ]));
    return;
  }
  for (const a of rows) {
    tbody.appendChild(el('tr', {}, [
      el('td', {}, [el('strong', { textContent: a.name })]),
      el('td', { textContent: a.id }),
      el('td', { textContent: a.supervisorName || '-' }),
      el('td', { textContent: a.stationName || '-' }),
      el('td', { textContent: formatCount(a.totalCount) }),
      el('td', { className: 'text-success-bold', textContent: formatCount(a.doneCount) }),
      el('td', { className: a.pendingCount > 0 ? 'text-danger-bold' : '', textContent: formatCount(a.pendingCount) }),
      el('td', { textContent: formatInr(a.totalValue) }),
      el('td', {}, [
        a.cleared
          ? el('span', { className: 'badge badge-success', textContent: 'CLEARED' })
          : el('span', { className: 'badge badge-danger', textContent: 'PENDING' })
      ])
    ]));
  }
}
