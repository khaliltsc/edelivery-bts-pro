import { apiRequest } from './api.js';
import { state, isTopAdmin } from './state.js';
import { el, clearNode, formatCount, showToast, confirmAction } from './ui.js';

let onGlobalRefresh = null;

export function populateAdminRoleAndStationSelects() {
  const roleSel = document.getElementById('nuRole');
  const stSel = document.getElementById('nuStationId');
  if (!roleSel || !stSel) return;

  clearNode(roleSel);
  const top = isTopAdmin();
  const roleOptions = top
    ? (state.user?.role === 'MasterAdmin'
      ? ['Scanner', 'DA', 'SubAdmin', 'Admin', 'SuperAdmin', 'MasterAdmin']
      : ['Scanner', 'DA', 'SubAdmin', 'Admin'])
    : ['Scanner', 'DA'];
  if (state.user?.role === 'Admin') roleOptions.push('SubAdmin');

  for (const r of roleOptions) {
    roleSel.appendChild(el('option', { value: r, textContent: r }));
  }

  clearNode(stSel);
  if (top) {
    stSel.disabled = false;
    stSel.appendChild(el('option', { value: 'ALL', textContent: 'ALL Stations' }));
    for (const s of state.stations) {
      stSel.appendChild(el('option', { value: s.id, textContent: s.name }));
    }
  } else {
    const lockedId = state.user?.stationId || '';
    const match = state.stations.find((s) => s.id === lockedId);
    stSel.appendChild(el('option', { value: lockedId, textContent: match ? match.name : lockedId }));
    stSel.disabled = true;
  }

  document.getElementById('subtabStationsBtn')?.classList.toggle('hidden', !top);
  document.getElementById('subtabAuditBtn')?.classList.toggle('hidden', !top);
}

export async function refreshAdminUsers() {
  const tbody = document.getElementById('adminUsersBody');
  if (!tbody) return;
  const res = await apiRequest('/api/v1/users');
  clearNode(tbody);
  if (!res.success || !Array.isArray(res.users)) {
    tbody.appendChild(el('tr', {}, [el('td', { colSpan: 6, className: 'empty-cell', textContent: res.error || 'Failed to load users.' })]));
    return;
  }
  for (const u of res.users) {
    const isSelf = u.id === state.user?.id;
    tbody.appendChild(el('tr', {}, [
      el('td', {}, [el('strong', { textContent: u.username })]),
      el('td', { textContent: u.fullName || '-' }),
      el('td', {}, [el('span', { className: 'badge badge-info', textContent: u.role })]),
      el('td', { textContent: u.stationId }),
      el('td', {}, [el('span', { className: `badge ${u.isActive ? 'badge-success' : 'badge-danger'}`, textContent: u.isActive ? 'Active' : 'Disabled' })]),
      el('td', {}, [
        isSelf
          ? el('span', { className: 'muted-sm', textContent: 'Current' })
          : el('button', {
              type: 'button',
              className: `btn btn-sm ${u.isActive ? 'btn-danger-outline' : 'btn-success'}`,
              textContent: u.isActive ? 'Disable' : 'Enable',
              onClick: async () => {
                const ok = await confirmAction(
                  u.isActive ? 'Disable User' : 'Enable User',
                  `${u.isActive ? 'Disable' : 'Re-enable'} account '${u.username}'? Active sessions will be revoked when disabled.`
                );
                if (!ok) return;
                const r = await apiRequest(`/api/v1/users/${encodeURIComponent(u.id)}`, {
                  method: 'PATCH',
                  body: { isActive: !u.isActive }
                });
                if (!r.success) return showToast(r.error || 'Update failed.', 'error');
                showToast(`Account '${u.username}' updated.`, 'success');
                await refreshAdminUsers();
              }
            })
      ])
    ]));
  }
}

export async function refreshAdminStations() {
  if (!isTopAdmin()) return;
  const tbody = document.getElementById('adminStationsBody');
  if (!tbody) return;
  const res = await apiRequest('/api/v1/stations');
  clearNode(tbody);
  if (!res.success || !Array.isArray(res.stations)) return;
  for (const s of res.stations) {
    tbody.appendChild(el('tr', {}, [
      el('td', {}, [el('strong', { textContent: s.name })]),
      el('td', { textContent: s.code }),
      el('td', { textContent: s.city || '-' }),
      el('td', { textContent: formatCount(s.archiveThreshold) }),
      el('td', {}, [el('span', { className: `badge ${s.isActive ? 'badge-success' : 'badge-danger'}`, textContent: s.isActive ? 'Active' : 'Inactive' })])
    ]));
  }
}

export async function refreshAdminArchives() {
  const aBody = document.getElementById('adminArchivesBody');
  const uBody = document.getElementById('adminUploadsBody');
  if (!aBody || !uBody) return;
  const q = state.activeStationId && state.activeStationId !== 'ALL'
    ? `?stationId=${encodeURIComponent(state.activeStationId)}`
    : '';
  const [arcRes, upRes] = await Promise.all([
    apiRequest(`/api/v1/archives${q}`),
    apiRequest(`/api/v1/uploads${q}`)
  ]);

  clearNode(aBody);
  if (!arcRes.success || !arcRes.batches?.length) {
    aBody.appendChild(el('tr', {}, [el('td', { colSpan: 7, className: 'empty-cell', textContent: 'No archive batches yet.' })]));
  } else {
    for (const b of arcRes.batches) {
      aBody.appendChild(el('tr', {}, [
        el('td', {}, [el('strong', { textContent: b.batchLabel })]),
        el('td', { textContent: b.stationName }),
        el('td', { textContent: b.triggerType }),
        el('td', { textContent: formatCount(b.rowCount) }),
        el('td', { textContent: b.cutoffDate || '-' }),
        el('td', { textContent: (b.createdAt || '').slice(0, 19).replace('T', ' ') }),
        el('td', {}, [
          b.restoredAt
            ? el('span', { className: 'badge badge-info', textContent: 'Restored' })
            : (isTopAdmin()
              ? el('button', {
                  type: 'button', className: 'btn btn-sm', textContent: 'Restore',
                  onClick: async () => {
                    const ok = await confirmAction('Restore Archive Batch', `Restore ${b.rowCount} rows from ${b.batchLabel}?`);
                    if (!ok) return;
                    const r = await apiRequest(`/api/v1/archives/${encodeURIComponent(b.id)}/restore`, { method: 'POST' });
                    if (!r.success) return showToast(r.error || 'Restore failed.', 'error');
                    showToast(`Restored ${r.restoredCount} rows.`, 'success');
                    await refreshAdminArchives();
                    if (onGlobalRefresh) await onGlobalRefresh();
                  }
                })
              : el('span', { className: 'muted-sm', textContent: 'Admin only' }))
        ])
      ]));
    }
  }

  clearNode(uBody);
  if (!upRes.success || !upRes.batches?.length) {
    uBody.appendChild(el('tr', {}, [el('td', { colSpan: 8, className: 'empty-cell', textContent: 'No MPD upload batches yet.' })]));
  } else {
    for (const u of upRes.batches) {
      uBody.appendChild(el('tr', {}, [
        el('td', { textContent: u.fileName }),
        el('td', { textContent: u.fileType.toUpperCase() }),
        el('td', { textContent: u.stationName }),
        el('td', { textContent: formatCount(u.totalRows) }),
        el('td', { textContent: formatCount(u.addedCount) }),
        el('td', { textContent: formatCount(u.duplicateCount) }),
        el('td', { textContent: u.uploadedByUsername }),
        el('td', { textContent: u.uploadDate })
      ]));
    }
  }
}

export async function refreshAdminAudit() {
  if (!isTopAdmin()) return;
  const tbody = document.getElementById('adminAuditBody');
  if (!tbody) return;
  const sev = document.getElementById('auditSeverityFilter')?.value || '';
  const qs = sev ? `?severity=${encodeURIComponent(sev)}` : '';
  const res = await apiRequest(`/api/v1/audit-logs${qs}`);
  clearNode(tbody);
  if (!res.success || !res.rows?.length) {
    tbody.appendChild(el('tr', {}, [el('td', { colSpan: 8, className: 'empty-cell', textContent: 'No audit log entries.' })]));
    return;
  }
  for (const r of res.rows) {
    const sevCls = r.severity === 'CRITICAL' ? 'badge-danger' : (r.severity === 'WARN' ? 'badge-warn' : 'badge-info');
    tbody.appendChild(el('tr', {}, [
      el('td', { textContent: (r.createdAt || '').slice(0, 19).replace('T', ' ') }),
      el('td', {}, [el('span', { className: `badge ${sevCls}`, textContent: r.severity })]),
      el('td', {}, [el('strong', { textContent: r.action })]),
      el('td', { textContent: r.actorUsername }),
      el('td', { textContent: r.actorRole }),
      el('td', { textContent: r.stationId || '-' }),
      el('td', { textContent: `${r.entityType}${r.entityId ? ':' + r.entityId.slice(0, 12) : ''}` }),
      el('td', { textContent: r.ipAddress || '-' })
    ]));
  }
}

export function initAdmin(refreshCb) {
  onGlobalRefresh = refreshCb;

  document.querySelectorAll('.admin-subtab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.subtab;
      document.querySelectorAll('.admin-subtab').forEach((b) => b.classList.toggle('btn-primary', b === btn));
      document.querySelectorAll('.admin-panel').forEach((p) => {
        const active = p.id === `admin-${target}`;
        p.classList.toggle('active', active);
        p.classList.toggle('hidden', !active);
      });
      if (target === 'users') refreshAdminUsers();
      if (target === 'stations') refreshAdminStations();
      if (target === 'archives') refreshAdminArchives();
      if (target === 'audit') refreshAdminAudit();
    });
  });

  document.getElementById('btnRefreshUsers')?.addEventListener('click', refreshAdminUsers);
  document.getElementById('btnRefreshStations')?.addEventListener('click', refreshAdminStations);
  document.getElementById('btnRefreshArchives')?.addEventListener('click', refreshAdminArchives);
  document.getElementById('btnRefreshAudit')?.addEventListener('click', refreshAdminAudit);
  document.getElementById('auditSeverityFilter')?.addEventListener('change', refreshAdminAudit);

  document.getElementById('createUserForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await apiRequest('/api/v1/users', {
      method: 'POST',
      body: {
        fullName: document.getElementById('nuFullName').value.trim(),
        username: document.getElementById('nuUsername').value.trim(),
        password: document.getElementById('nuPassword').value,
        role: document.getElementById('nuRole').value,
        stationId: document.getElementById('nuStationId').value,
        associateId: document.getElementById('nuAssocId').value.trim(),
        supervisorName: document.getElementById('nuSupervisor').value.trim()
      }
    });
    if (!res.success) return showToast(res.error || 'Could not create user.', 'error');
    e.target.reset();
    showToast(`User '${res.user.username}' created.`, 'success');
    await refreshAdminUsers();
  });

  document.getElementById('createStationForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await apiRequest('/api/v1/stations', {
      method: 'POST',
      body: {
        stationName: document.getElementById('nsStationName').value.trim(),
        city: document.getElementById('nsCity').value.trim(),
        archiveThreshold: document.getElementById('nsThreshold').value,
        supervisorDefault: document.getElementById('nsSupervisor').value.trim(),
        externalSheetId: document.getElementById('nsExternalSheet').value.trim()
      }
    });
    if (!res.success) return showToast(res.error || 'Could not register station.', 'error');
    e.target.reset();
    showToast(`Station '${res.station.name}' registered.`, 'success');
    if (onGlobalRefresh) await onGlobalRefresh();
    await refreshAdminStations();
  });
}
