export const state = {
  user: null,
  csrfToken: '',
  stations: [],
  activeStationId: 'ALL',
  serverTodayIso: '',
  selectedDateIso: '',
  availableDates: new Set(),
  kpis: {
    freshCount: 0,
    freshValue: 0,
    carryForwardCount: 0,
    totalActive: 0,
    totalValue: 0,
    btsDone: 0,
    btsRate: 0,
    pendingCount: 0,
    pendingValue: 0,
    fallbackCount: 0,
    exceptionCount: 0
  },
  parcels: [],
  pendingAssociates: [],
  associateSummary: [],
  trends: [],
  stationBreakdown: [],
  pagination: { page: 1, pageSize: 50, total: 0, totalPages: 1 },
  filters: {
    search: '',
    status: 'ALL',
    sortBy: 'createdAt',
    sortDir: 'DESC'
  },
  calViewYear: new Date().getFullYear(),
  calViewMonth: new Date().getMonth()
};

export function isTopAdmin() {
  return state.user && (state.user.role === 'MasterAdmin' || state.user.role === 'SuperAdmin');
}

export function isAnyAdmin() {
  return state.user && ['MasterAdmin', 'SuperAdmin', 'Admin', 'SubAdmin'].includes(state.user.role);
}

export function canUploadMpd() {
  return isAnyAdmin();
}

export function canWriteScan() {
  return state.user && ['MasterAdmin', 'SuperAdmin', 'Admin', 'SubAdmin', 'Scanner'].includes(state.user.role);
}

export function canUploadPhoto() {
  return state.user && ['MasterAdmin', 'SuperAdmin', 'Admin', 'SubAdmin', 'DA'].includes(state.user.role);
}

export function resetClientState() {
  state.user = null;
  state.csrfToken = '';
  state.stations = [];
  state.activeStationId = 'ALL';
  state.selectedDateIso = '';
  state.availableDates = new Set();
  state.parcels = [];
  state.pendingAssociates = [];
  state.associateSummary = [];
  state.trends = [];
  state.stationBreakdown = [];
  state.pagination = { page: 1, pageSize: 50, total: 0, totalPages: 1 };
}
