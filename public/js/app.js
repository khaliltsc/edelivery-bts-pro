import { apiRequest, setUnauthorizedHandler } from './api.js';
import { state, isTopAdmin, isAnyAdmin, canUploadMpd, canUploadPhoto, resetClientState } from './state.js';
import { el, clearNode, formatInr, formatCount, showToast, setupConfirmDialog } from './ui.js';
import { renderStatusDonut, renderDailyTrendChart, renderStationBars } from './charts.js';
import { initCalendar, updateDateButtons } from './calendar.js';
import { initScanner, refreshRecentScans, clearQueue } from './scanner.js';
import { initTables, renderPendingAssociates, renderShipmentsTable, renderDaReportTable } from './tables.js';
import { initReports, refreshEodSummary } from './reports.js';
import { initPhotos, refreshPhotos } from './photos.js';
import { initAdmin, populateAdminRoleAndStationSelects, refreshAdminUsers, refreshAdminStations, refreshAdminArchives, refreshAdminAudit } from './admin.js';

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('ed_theme', theme); } catch { /* ignore */ }
}

function showLogin() {
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('loginView').classList.remove('hidden');
}

function showApp() {
  document.getElementById('loginView').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');

  const u = state.user;
  document.getElementById('userMetaText').textContent =
    `${u.fullName || u.username} · ${u.role} · Station: ${u.stationId}`;
  document.getElementById('navTabAdmin').classList.toggle('hidden', !isAnyAdmin());
  document.getElementById('lblUploadMpd').classList.toggle('hidden', !canUploadMpd());
  document.getElementById('btnManualArchive').classList.toggle('hidden', !['MasterAdmin', 'SuperAdmin', 'Admin'].includes(u.role));
  document.getElementById('photoUploadPanel').classList.toggle('hidden', !canUploadPhoto());
  document.getElementById('passwordBanner').classList.toggle('hidden', !u.mustChangePassword);

  renderStationDropdown();
  populateAdminRoleAndStationSelects();
}

function renderStationDropdown() {
  const sel = document.getElementById('stationFilter');
  const prev = state.activeStationId;
  clearNode(sel);
  if (isTopAdmin()) {
    sel.appendChild(el('option', { value: 'ALL', textContent: 'ALL Stations' }));
  }
  for (const s of state.stations) {
    sel.appendChild(el('option', { value: s.id, textContent: s.name }));
  }
  sel.disabled = !isTopAdmin();

  if (prev && Array.from(sel.options).some((o) => o.value === prev)) {
    sel.value = prev;
  } else if (sel.options.length > 0) {
    sel.value = sel.options[0].value;
    state.activeStationId = sel.value;
  }
}

function renderKpis() {
  const k = state.kpis;
  document.getElementById('kpiUploaded').textContent = formatCount(k.freshCount);
  document.getElementById('kpiUploadedSub').textContent = `Value: ${formatInr(k.freshValue)}`;
  document.getElementById('kpiCarryFwd').textContent = formatCount(k.carryForwardCount);
  document.getElementById('kpiTotalActive').textContent = formatCount(k.totalActive);
  document.getElementById('kpiTotalValue').textContent = `Total Value: ${formatInr(k.totalValue)}`;
  document.getElementById('kpiBtsDone').textContent = formatCount(k.btsDone);
  document.getElementById('kpiBtsRate').textContent = `${k.btsRate}% Verified`;
  document.getElementById('kpiPending').textContent = formatCount(k.pendingCount);
  document.getElementById('kpiPendingRisk').textContent = `Risk: ${formatInr(k.pendingValue)}`;
}

export async function refreshDashboard() {
  if (!state.user) return;
  const params = new URLSearchParams();
  if (state.activeStationId) params.set('stationId', state.activeStationId);
  if (state.selectedDateIso) params.set('date', state.selectedDateIso);
  if (state.filters.search) params.set('search', state.filters.search);
  if (state.filters.status) params.set('status', state.filters.status);
  params.set('sortBy', state.filters.sortBy);
  params.set('sortDir', state.filters.sortDir);
  params.set('page', String(state.pagination.page));
  params.set('pageSize', String(state.pagination.pageSize));

  const res = await apiRequest(`/api/v1/dashboard?${params.toString()}`);
  if (!res.success) {
    showToast(res.error || 'Failed to sync dashboard.', 'error');
    return;
  }

  state.serverTodayIso = res.todayDate || '';
  if (!state.selectedDateIso) state.selectedDateIso = res.appliedDate || state.serverTodayIso || 'ALL';
  state.availableDates = new Set(Array.isArray(res.availableDates) ? res.availableDates : []);
  state.kpis = res.kpis || state.kpis;
  state.parcels = res.parcels || [];
  state.pendingAssociates = res.pendingAssociates || [];
  state.associateSummary = res.associateSummary || [];
  state.trends = res.trends || [];
  state.stationBreakdown = res.stationBreakdown || [];
  state.pagination = res.pagination || state.pagination;
  if (Array.isArray(res.stations)) {
    state.stations = res.stations;
    renderStationDropdown();
    populateAdminRoleAndStationSelects();
  }

  updateDateButtons();
  renderKpis();
  renderStatusDonut(document.getElementById('chartStatusDonut'), state.kpis);
  renderDailyTrendChart(document.getElementById('chartDailyTrend'), state.trends);
  renderStationBars(document.getElementById('chartStationBars'), state.stationBreakdown);
  renderPendingAssociates();
  renderShipmentsTable();
  renderDaReportTable();
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
  if (tabName === 'scanner') {
    refreshRecentScans();
    document.getElementById('manualBarcodeInput')?.focus();
  } else if (tabName === 'reports') {
    refreshEodSummary();
  } else if (tabName === 'photos') {
    refreshPhotos();
  } else if (tabName === 'admin' && isAnyAdmin()) {
    refreshAdminUsers();
    refreshAdminStations();
    refreshAdminArchives();
    refreshAdminAudit();
  }
}

async function handleLogout() {
  await apiRequest('/api/v1/auth/logout', { method: 'POST', skipAuthRedirect: true });
  clearQueue();
  resetClientState();
  document.getElementById('loginForm')?.reset();
  document.getElementById('loginError').textContent = '';
  showLogin();
}

function initPasswordModal() {
  const dlg = document.getElementById('passwordDialog');
  const open = () => {
    document.getElementById('cpError').textContent = '';
    document.getElementById('changePasswordForm').reset();
    dlg.showModal();
  };
  document.getElementById('btnChangePassword')?.addEventListener('click', open);
  document.getElementById('btnBannerChangePw')?.addEventListener('click', open);
  document.getElementById('passwordDialogClose')?.addEventListener('click', () => dlg.close());
  document.getElementById('passwordDialogCancel')?.addEventListener('click', () => dlg.close());
  document.getElementById('changePasswordForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cur = document.getElementById('cpCurrent').value;
    const next = document.getElementById('cpNew').value;
    const conf = document.getElementById('cpConfirm').value;
    const errEl = document.getElementById('cpError');
    if (next !== conf) {
      errEl.textContent = 'New passwords do not match.';
      return;
    }
    const res = await apiRequest('/api/v1/auth/change-password', {
      method: 'POST',
      body: { currentPassword: cur, newPassword: next }
    });
    if (!res.success) {
      errEl.textContent = res.error || 'Could not update password.';
      return;
    }
    state.csrfToken = res.csrfToken || state.csrfToken;
    if (state.user) state.user.mustChangePassword = false;
    document.getElementById('passwordBanner').classList.add('hidden');
    dlg.close();
    showToast('Password updated successfully.', 'success');
  });
}

async function bootstrap() {
  try {
    const savedTheme = localStorage.getItem('ed_theme');
    if (savedTheme === 'light' || savedTheme === 'dark') applyTheme(savedTheme);
  } catch { /* ignore */ }

  setupConfirmDialog();
  setUnauthorizedHandler(() => {
    resetClientState();
    showLogin();
  });

  document.getElementById('btnThemeToggle')?.addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  });

  document.getElementById('toggleLoginPassword')?.addEventListener('click', (e) => {
    const inp = document.getElementById('loginPassword');
    const isPw = inp.type === 'password';
    inp.type = isPw ? 'text' : 'password';
    e.target.textContent = isPw ? 'Hide' : 'Show';
  });

  document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('loginError');
    errEl.textContent = '';
    const btn = document.getElementById('btnLogin');
    btn.disabled = true;
    try {
      const res = await apiRequest('/api/v1/auth/login', {
        method: 'POST',
        skipAuthRedirect: true,
        body: {
          username: document.getElementById('loginUsername').value.trim(),
          password: document.getElementById('loginPassword').value
        }
      });
      if (!res.success) {
        errEl.textContent = res.error || 'Sign in failed.';
        return;
      }
      state.user = res.user;
      state.csrfToken = res.csrfToken;
      state.activeStationId = isTopAdmin() ? 'ALL' : (res.user.stationId || '');
      const meRes = await apiRequest('/api/v1/auth/me');
      if (meRes.success) state.stations = meRes.stations || [];
      showApp();
      await refreshDashboard();
      showToast(`Welcome back, ${state.user.fullName || state.user.username}.`, 'success');
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('btnLogout')?.addEventListener('click', handleLogout);
  document.getElementById('btnSyncNow')?.addEventListener('click', refreshDashboard);
  document.getElementById('btnJumpScanner')?.addEventListener('click', () => switchTab('scanner'));
  document.getElementById('stationFilter')?.addEventListener('change', (e) => {
    state.activeStationId = e.target.value;
    state.pagination.page = 1;
    refreshDashboard();
  });

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  initPasswordModal();
  initCalendar(() => {
    state.pagination.page = 1;
    refreshDashboard();
  });
  initScanner(refreshDashboard);
  initTables(refreshDashboard);
  initReports(refreshDashboard);
  initPhotos();
  initAdmin(refreshDashboard);

  // Restore existing HttpOnly cookie session safely from server
  const meRes = await apiRequest('/api/v1/auth/me', { skipAuthRedirect: true });
  if (meRes.success && meRes.user) {
    state.user = meRes.user;
    state.csrfToken = meRes.csrfToken || '';
    state.stations = meRes.stations || [];
    state.activeStationId = isTopAdmin() ? 'ALL' : (meRes.user.stationId || '');
    showApp();
    await refreshDashboard();
  } else {
    showLogin();
  }
}

document.addEventListener('DOMContentLoaded', bootstrap);
