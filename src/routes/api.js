'use strict';
const { readJsonBody } = require('../middleware/bodyParser');
const { getClientIp } = require('../middleware/security');
const { NotFoundError, BadRequestError, ForbiddenError } = require('../utils/errors');
const { isTopAdmin } = require('../middleware/auth');

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const buf = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(buf);
}

function buildSessionCookie(config, token, maxAgeSeconds) {
  const parts = [
    `${config.cookieName}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (config.cookieSecure) parts.push('Secure');
  return parts.join('; ');
}

function clearSessionCookie(config) {
  return buildSessionCookie(config, '', 0);
}

function createApiRouter({ services, middleware, limiters, config, db }) {
  const { authenticate: auth, requirePermission, requireStationAccess } = middleware;

  async function handleLegacyGas(req, res, ipAddress) {
    const body = await readJsonBody(req, config.maxJsonBodyBytes);
    const action = String(body.action || '').trim();
    if (!action) throw new BadRequestError('Missing action parameter.');

    if (action === 'login') {
      limiters.auth.enforce(`auth:${ipAddress}`, res);
      const result = services.auth.login({
        username: body.username,
        password: body.password,
        ipAddress,
        userAgent: req.headers['user-agent'] || ''
      });
      res.setHeader('Set-Cookie', buildSessionCookie(config, result.token, config.sessionTtlHours * 3600));
      return sendJson(res, 200, {
        success: true,
        token: result.token,
        csrfToken: result.csrfToken,
        user: result.user
      });
    }

    // Legacy RPC requires valid session; CSRF skipped ONLY when not cookie-authenticated
    const ctx = auth(req, body.token || '');
    if (ctx.session?.source === 'legacy_body') {
      res.setHeader('Deprecation', 'true');
      res.setHeader('Warning', '299 - "Body token authentication on /api/gas is deprecated; migrate to /api/v1/* with HttpOnly cookies or Authorization Bearer headers."');
    }

    if (action === 'getDashboardData') {
      requirePermission(ctx, 'dashboard:read');
      const stationId = requireStationAccess(ctx, body.targetStationId);
      const dash = services.shipments.getDashboardData({
        stationId,
        date: body.targetDate || '',
        search: body.search || '',
        page: body.page || 1,
        pageSize: body.pageSize || 500
      });
      const stationsList = services.stations.listStationsForUser(ctx.user).map((s) => ({ id: s.id, name: s.name }));
      return sendJson(res, 200, {
        success: true,
        todayDate: dash.todayDate,
        appliedDate: dash.appliedDate,
        availableDates: dash.availableDates,
        parcels: dash.parcels,
        kpis: dash.kpis,
        pagination: dash.pagination,
        stationsList
      });
    }

    if (action === 'syncOfflineScans') {
      requirePermission(ctx, 'scan:write');
      const stationId = requireStationAccess(ctx, body.targetStationId || ctx.user.stationId);
      const result = services.scans.syncScans({ ctx, scans: body.scans, stationId, ipAddress });
      services.shipments.invalidateCache();
      return sendJson(res, 200, { success: true, ...result });
    }

    if (action === 'uploadMPD') {
      requirePermission(ctx, 'mpd:upload');
      limiters.upload.enforce(`upload:${ctx.user.id}`, res);
      const stationId = requireStationAccess(ctx, body.targetStationId);
      const result = services.shipments.uploadMpd({ ctx, stationId, payload: body, ipAddress });
      return sendJson(res, 200, { success: true, ...result });
    }

    if (action === 'archiveOldData') {
      requirePermission(ctx, 'archive:run');
      const stationId = requireStationAccess(ctx, body.targetStationId);
      const result = services.archives.runArchive({ ctx, stationId, triggerType: 'MANUAL', ipAddress });
      services.shipments.invalidateCache();
      return sendJson(res, 200, { success: true, ...result });
    }

    if (action === 'addUser') {
      requirePermission(ctx, 'user:create');
      const user = services.users.createUser({ ctx, payload: body.newUser || body, ipAddress });
      return sendJson(res, 200, { success: true, user, message: `User '${user.username}' created.` });
    }

    if (action === 'registerStation') {
      requirePermission(ctx, 'station:create');
      const station = services.stations.createStation({ ctx, payload: body, ipAddress });
      services.shipments.invalidateCache();
      return sendJson(res, 200, {
        success: true,
        stationId: station.id,
        stationName: station.name,
        station
      });
    }

    if (action === 'uploadDAPhoto') {
      requirePermission(ctx, 'photo:upload');
      limiters.upload.enforce(`upload:${ctx.user.id}`, res);
      const stationId = requireStationAccess(ctx, body.targetStationId || ctx.user.stationId);
      const photo = services.photos.uploadPhoto({ ctx, stationId, payload: body, ipAddress });
      return sendJson(res, 200, { success: true, photo });
    }

    throw new BadRequestError(`Unsupported action: ${action}`);
  }

  async function handle(req, res, url) {
    const method = (req.method || 'GET').toUpperCase();
    const pathname = url.pathname;
    const ipAddress = getClientIp(req, config);

    // Health checks (bypass rate limits)
    if (pathname === '/healthz' && method === 'GET') {
      return sendJson(res, 200, { status: 'ok', service: 'edelivery-bts-pro', uptimeSec: Math.round(process.uptime()) });
    }
    if (pathname === '/readyz' && method === 'GET') {
      const check = db.prepare('SELECT 1 AS ok').get();
      if (!check || check.ok !== 1) return sendJson(res, 503, { status: 'not_ready' });
      return sendJson(res, 200, { status: 'ready', db: 'sqlite_ok' });
    }

    limiters.global.enforce(`ip:${ipAddress}`, res);

    // Legacy Apps Script RPC compatibility endpoint
    if (pathname === '/api/gas' && method === 'POST') {
      return handleLegacyGas(req, res, ipAddress);
    }

    // ---- Auth Endpoints ----
    if (pathname === '/api/v1/auth/login' && method === 'POST') {
      limiters.auth.enforce(`auth:${ipAddress}`, res);
      const body = await readJsonBody(req, 16 * 1024);
      const result = services.auth.login({
        username: body.username,
        password: body.password,
        ipAddress,
        userAgent: req.headers['user-agent'] || ''
      });
      res.setHeader('Set-Cookie', buildSessionCookie(config, result.token, config.sessionTtlHours * 3600));
      return sendJson(res, 200, {
        success: true,
        csrfToken: result.csrfToken,
        expiresAt: result.expiresAt,
        user: result.user
      });
    }

    if (pathname === '/api/v1/auth/logout' && method === 'POST') {
      let ctx = null;
      try { ctx = auth(req, '', { requireCsrf: false }); } catch { /* clear cookie anyway */ }
      if (ctx) services.auth.logout({ ctx, ipAddress });
      res.setHeader('Set-Cookie', clearSessionCookie(config));
      return sendJson(res, 200, { success: true });
    }

    if (pathname === '/api/v1/auth/me' && method === 'GET') {
      const ctx = auth(req);
      const stations = services.stations.listStationsForUser(ctx.user);
      return sendJson(res, 200, {
        success: true,
        user: ctx.user,
        csrfToken: ctx.session.csrfToken,
        expiresAt: ctx.session.expiresAt,
        stations
      });
    }

    if (pathname === '/api/v1/auth/change-password' && method === 'POST') {
      const ctx = auth(req);
      const body = await readJsonBody(req, 16 * 1024);
      const result = services.auth.changePassword({
        ctx,
        currentPassword: body.currentPassword,
        newPassword: body.newPassword,
        ipAddress
      });
      res.setHeader('Set-Cookie', buildSessionCookie(config, result.token, config.sessionTtlHours * 3600));
      return sendJson(res, 200, {
        success: true,
        csrfToken: result.csrfToken,
        expiresAt: result.expiresAt,
        message: result.message
      });
    }

    // ---- Dashboard ----
    if (pathname === '/api/v1/dashboard' && method === 'GET') {
      const ctx = auth(req);
      requirePermission(ctx, 'dashboard:read');
      const stationId = requireStationAccess(ctx, url.searchParams.get('stationId') || '');
      const data = services.shipments.getDashboardData({
        stationId,
        date: url.searchParams.get('date') || '',
        search: url.searchParams.get('search') || '',
        status: url.searchParams.get('status') || 'ALL',
        associateId: url.searchParams.get('associateId') || 'ALL',
        sortBy: url.searchParams.get('sortBy') || 'createdAt',
        sortDir: url.searchParams.get('sortDir') || 'DESC',
        page: url.searchParams.get('page') || 1,
        pageSize: url.searchParams.get('pageSize') || 50
      });
      const stations = services.stations.listStationsForUser(ctx.user);
      return sendJson(res, 200, { success: true, ...data, stations });
    }

    // ---- Shipments & MPD Upload ----
    if (pathname === '/api/v1/shipments/upload' && method === 'POST') {
      const ctx = auth(req);
      requirePermission(ctx, 'mpd:upload');
      limiters.upload.enforce(`upload:${ctx.user.id}`, res);
      const body = await readJsonBody(req, config.maxJsonBodyBytes);
      const stationId = requireStationAccess(ctx, body.stationId || body.targetStationId);
      if (!stationId || stationId === 'ALL') {
        throw new BadRequestError('Please select a specific target station for MPD upload.');
      }
      const result = services.shipments.uploadMpd({ ctx, stationId, payload: body, ipAddress });
      return sendJson(res, 201, { success: true, ...result });
    }

    const shipmentStatusMatch = pathname.match(/^\/api\/v1\/shipments\/([^/]+)\/status$/);
    if (shipmentStatusMatch && (method === 'PATCH' || method === 'PUT')) {
      const ctx = auth(req);
      requirePermission(ctx, 'shipment:write');
      const body = await readJsonBody(req, 16 * 1024);
      const id = decodeURIComponent(shipmentStatusMatch[1]);
      const existing = services.shipmentRepo.findById(id);
      if (!existing) throw new NotFoundError('Shipment not found.');
      requireStationAccess(ctx, existing.stationId);
      const updated = services.shipments.updateShipmentStatus({
        ctx,
        id,
        status: body.status,
        notes: body.notes,
        ipAddress
      });
      return sendJson(res, 200, { success: true, shipment: updated });
    }

    if (pathname === '/api/v1/uploads' && method === 'GET') {
      const ctx = auth(req);
      requirePermission(ctx, 'mpd:upload');
      const stationId = requireStationAccess(ctx, url.searchParams.get('stationId') || '');
      return sendJson(res, 200, { success: true, batches: services.shipments.listUploadBatches(stationId) });
    }

    // ---- Scans ----
    if (pathname === '/api/v1/scans/sync' && method === 'POST') {
      const ctx = auth(req);
      requirePermission(ctx, 'scan:write');
      const body = await readJsonBody(req, 2 * 1024 * 1024);
      const stationId = requireStationAccess(ctx, body.stationId || ctx.user.stationId);
      const result = services.scans.syncScans({ ctx, scans: body.scans, stationId, ipAddress });
      services.shipments.invalidateCache();
      return sendJson(res, 200, { success: true, ...result });
    }

    if (pathname === '/api/v1/scans/recent' && method === 'GET') {
      const ctx = auth(req);
      requirePermission(ctx, 'dashboard:read');
      const stationId = requireStationAccess(ctx, url.searchParams.get('stationId') || '');
      const limit = Number.parseInt(url.searchParams.get('limit') || '40', 10) || 40;
      return sendJson(res, 200, { success: true, events: services.scans.listRecent(stationId, limit) });
    }

    // ---- Reports & Export ----
    if (pathname === '/api/v1/reports/eod' && method === 'GET') {
      const ctx = auth(req);
      requirePermission(ctx, 'report:read');
      const stationId = requireStationAccess(ctx, url.searchParams.get('stationId') || '');
      const stObj = stationId !== 'ALL' ? services.stationRepo.findById(stationId) : null;
      const summary = services.reports.buildEodSummary({
        stationId,
        stationName: stObj ? stObj.name : 'ALL STATIONS',
        date: url.searchParams.get('date') || ''
      });
      return sendJson(res, 200, { success: true, ...summary });
    }

    if (pathname === '/api/v1/reports/export' && method === 'GET') {
      const ctx = auth(req);
      requirePermission(ctx, 'report:export');
      const stationId = requireStationAccess(ctx, url.searchParams.get('stationId') || '');
      const format = (url.searchParams.get('format') || 'xlsx').toLowerCase() === 'csv' ? 'csv' : 'xlsx';
      const exported = services.reports.exportReport({
        ctx,
        stationId,
        date: url.searchParams.get('date') || '',
        status: url.searchParams.get('status') || 'ALL',
        search: url.searchParams.get('search') || '',
        format,
        ipAddress
      });
      res.writeHead(200, {
        'Content-Type': exported.contentType,
        'Content-Disposition': `attachment; filename="${exported.fileName}"`,
        'Content-Length': exported.buffer.length,
        'Cache-Control': 'no-store',
        'X-Export-Truncated': exported.truncated ? 'true' : 'false',
        'X-Export-Total': String(exported.totalRows),
        'X-Export-Limit': String(exported.limit)
      });
      return res.end(exported.buffer);
    }

    // ---- Archives ----
    if (pathname === '/api/v1/archives' && method === 'GET') {
      const ctx = auth(req);
      requirePermission(ctx, 'archive:run');
      const stationId = requireStationAccess(ctx, url.searchParams.get('stationId') || '');
      return sendJson(res, 200, { success: true, batches: services.archives.listBatches(stationId) });
    }

    if (pathname === '/api/v1/archives/run' && method === 'POST') {
      const ctx = auth(req);
      requirePermission(ctx, 'archive:run');
      const body = await readJsonBody(req, 16 * 1024);
      const stationId = requireStationAccess(ctx, body.stationId || body.targetStationId);
      if (!stationId || stationId === 'ALL') {
        throw new BadRequestError('Please select a specific station to archive.');
      }
      const result = services.archives.runArchive({ ctx, stationId, triggerType: 'MANUAL', ipAddress });
      services.shipments.invalidateCache();
      return sendJson(res, 200, { success: true, ...result });
    }

    const archiveRestoreMatch = pathname.match(/^\/api\/v1\/archives\/([^/]+)\/restore$/);
    if (archiveRestoreMatch && method === 'POST') {
      const ctx = auth(req);
      requirePermission(ctx, 'archive:restore');
      const batchId = decodeURIComponent(archiveRestoreMatch[1]);
      const result = services.archives.restoreBatch({ ctx, batchId, ipAddress });
      services.shipments.invalidateCache();
      return sendJson(res, 200, { success: true, ...result });
    }

    // ---- Photos ----
    if (pathname === '/api/v1/photos' && method === 'GET') {
      const ctx = auth(req);
      requirePermission(ctx, 'photo:read');
      const stationId = requireStationAccess(ctx, url.searchParams.get('stationId') || '');
      return sendJson(res, 200, { success: true, photos: services.photos.listPhotos(stationId) });
    }

    if (pathname === '/api/v1/photos' && method === 'POST') {
      const ctx = auth(req);
      requirePermission(ctx, 'photo:upload');
      limiters.upload.enforce(`upload:${ctx.user.id}`, res);
      const body = await readJsonBody(req, Math.ceil(config.maxUploadImageBytes * 1.5) + 65536);
      const stationId = requireStationAccess(ctx, body.stationId || ctx.user.stationId);
      if (!stationId || stationId === 'ALL') {
        throw new BadRequestError('Please select a specific station for photo proof upload.');
      }
      const photo = services.photos.uploadPhoto({ ctx, stationId, payload: body, ipAddress });
      return sendJson(res, 201, { success: true, photo });
    }

    const photoFileMatch = pathname.match(/^\/api\/v1\/photos\/([^/]+)\/file$/);
    if (photoFileMatch && method === 'GET') {
      const ctx = auth(req);
      requirePermission(ctx, 'photo:read');
      const id = decodeURIComponent(photoFileMatch[1]);
      const { meta, buffer } = services.photos.getPhotoFile(id);
      requireStationAccess(ctx, meta.stationId);
      res.writeHead(200, {
        'Content-Type': meta.mimeType,
        'Content-Length': buffer.length,
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(buffer);
    }

    // ---- Stations ----
    if (pathname === '/api/v1/stations' && method === 'GET') {
      const ctx = auth(req);
      requirePermission(ctx, 'station:read');
      return sendJson(res, 200, { success: true, stations: services.stations.listStationsForUser(ctx.user) });
    }

    if (pathname === '/api/v1/stations' && method === 'POST') {
      const ctx = auth(req);
      requirePermission(ctx, 'station:create');
      const body = await readJsonBody(req, 32 * 1024);
      const station = services.stations.createStation({ ctx, payload: body, ipAddress });
      services.shipments.invalidateCache();
      return sendJson(res, 201, { success: true, station });
    }

    const stationMatch = pathname.match(/^\/api\/v1\/stations\/([^/]+)$/);
    if (stationMatch && (method === 'PATCH' || method === 'PUT')) {
      const ctx = auth(req);
      requirePermission(ctx, 'station:update');
      const body = await readJsonBody(req, 32 * 1024);
      const station = services.stations.updateStation({ ctx, id: decodeURIComponent(stationMatch[1]), payload: body, ipAddress });
      services.shipments.invalidateCache();
      return sendJson(res, 200, { success: true, station });
    }

    // ---- Users ----
    if (pathname === '/api/v1/users' && method === 'GET') {
      const ctx = auth(req);
      requirePermission(ctx, 'user:read');
      const users = services.users.listUsers({ ctx, stationId: url.searchParams.get('stationId') || '' });
      return sendJson(res, 200, { success: true, users });
    }

    if (pathname === '/api/v1/users' && method === 'POST') {
      const ctx = auth(req);
      requirePermission(ctx, 'user:create');
      const body = await readJsonBody(req, 32 * 1024);
      const user = services.users.createUser({ ctx, payload: body, ipAddress });
      return sendJson(res, 201, { success: true, user });
    }

    const userMatch = pathname.match(/^\/api\/v1\/users\/([^/]+)$/);
    if (userMatch && (method === 'PATCH' || method === 'PUT')) {
      const ctx = auth(req);
      requirePermission(ctx, 'user:update');
      const body = await readJsonBody(req, 32 * 1024);
      const user = services.users.updateUser({ ctx, id: decodeURIComponent(userMatch[1]), payload: body, ipAddress });
      return sendJson(res, 200, { success: true, user });
    }

    // ---- Audit Logs ----
    if (pathname === '/api/v1/audit-logs' && method === 'GET') {
      const ctx = auth(req);
      requirePermission(ctx, 'audit:read');
      const limit = Math.min(200, Math.max(1, Number.parseInt(url.searchParams.get('limit') || '100', 10) || 100));
      const offset = Math.max(0, Number.parseInt(url.searchParams.get('offset') || '0', 10) || 0);
      const data = services.audit.query({
        stationId: isTopAdmin(ctx.user.role) ? (url.searchParams.get('stationId') || 'ALL') : ctx.user.stationId,
        action: url.searchParams.get('action') || '',
        severity: url.searchParams.get('severity') || '',
        limit,
        offset
      });
      return sendJson(res, 200, { success: true, ...data });
    }

    // ---- System Settings ----
    if (pathname === '/api/v1/settings' && method === 'GET') {
      const ctx = auth(req);
      if (!isTopAdmin(ctx.user.role)) throw new ForbiddenError('Only MasterAdmin/SuperAdmin may view system settings.');
      const rows = db.prepare('SELECT key, value, description, updated_at AS updatedAt FROM system_settings ORDER BY key ASC').all();
      return sendJson(res, 200, { success: true, settings: rows });
    }

    throw new NotFoundError(`API endpoint not found: ${method} ${pathname}`);
  }

  return { handle };
}

module.exports = { createApiRouter, sendJson };
