'use strict';
const http = require('node:http');
const { loadConfig } = require('./config/env');
const { openDatabase, runMigrations, checkpointWal } = require('./db/database');
const { createLogger } = require('./utils/logger');
const { toSafeHttpError } = require('./utils/errors');
const { applySecurityHeaders, applyCors } = require('./middleware/security');
const { SlidingWindowRateLimiter } = require('./middleware/rateLimit');
const { createAuthMiddleware } = require('./middleware/auth');

const { createStationRepo } = require('./repositories/stationRepo');
const { createUserRepo } = require('./repositories/userRepo');
const { createSessionRepo } = require('./repositories/sessionRepo');
const { createShipmentRepo } = require('./repositories/shipmentRepo');
const { createScanRepo } = require('./repositories/scanRepo');
const { createArchiveRepo } = require('./repositories/archiveRepo');
const { createPhotoRepo } = require('./repositories/photoRepo');
const { createUploadBatchRepo } = require('./repositories/uploadBatchRepo');
const { createAuditRepo } = require('./repositories/auditRepo');

const { createAuditService } = require('./services/auditService');
const { createAuthService } = require('./services/authService');
const { createStationService } = require('./services/stationService');
const { createUserService } = require('./services/userService');
const { createArchiveService } = require('./services/archiveService');
const { createShipmentService } = require('./services/shipmentService');
const { createScanService } = require('./services/scanService');
const { createPhotoService } = require('./services/photoService');
const { createReportService } = require('./services/reportService');

const { createApiRouter, sendJson } = require('./routes/api');
const { createStaticHandler } = require('./routes/static');

function createApp(overrides = {}) {
  const config = overrides.config || loadConfig(overrides);
  const logger = overrides.logger || createLogger({ silent: Boolean(overrides.silent), level: config.isProd ? 'info' : 'debug' });

  const db = overrides.db || openDatabase(config.dbPath);
  if (!overrides.skipMigrations) {
    runMigrations(db);
  }

  // Wire repositories
  const stationRepo = createStationRepo(db);
  const userRepo = createUserRepo(db);
  const sessionRepo = createSessionRepo(db);
  const shipmentRepo = createShipmentRepo(db);
  const scanRepo = createScanRepo(db);
  const archiveRepo = createArchiveRepo(db);
  const photoRepo = createPhotoRepo(db);
  const uploadBatchRepo = createUploadBatchRepo(db);
  const auditRepo = createAuditRepo(db);

  // Wire services
  const auditService = createAuditService({ auditRepo });
  const authService = createAuthService({ userRepo, sessionRepo, auditService, config });
  const stationService = createStationService({ stationRepo, auditService, config });
  const userService = createUserService({ userRepo, stationRepo, sessionRepo, auditService });
  const archiveService = createArchiveService({ db, shipmentRepo, archiveRepo, stationRepo, auditService, config });
  const shipmentService = createShipmentService({ db, shipmentRepo, stationRepo, uploadBatchRepo, archiveService, auditService, config });
  const scanService = createScanService({ db, shipmentRepo, scanRepo, auditService, config });
  const photoService = createPhotoService({ photoRepo, shipmentRepo, auditService, config });
  const reportService = createReportService({ shipmentRepo, auditService, config });

  const services = {
    audit: auditService,
    auth: authService,
    stations: stationService,
    users: userService,
    archives: archiveService,
    shipments: shipmentService,
    scans: scanService,
    photos: photoService,
    reports: reportService,
    stationRepo,
    shipmentRepo
  };

  const middleware = createAuthMiddleware({ sessionRepo, userRepo, config });
  const limiters = {
    global: new SlidingWindowRateLimiter({ windowMs: config.rateLimitWindowMs, max: config.rateLimitMaxGlobal }),
    auth: new SlidingWindowRateLimiter({ windowMs: config.rateLimitWindowMs, max: config.rateLimitMaxAuth }),
    upload: new SlidingWindowRateLimiter({ windowMs: config.rateLimitWindowMs, max: config.rateLimitMaxUpload })
  };

  const apiRouter = createApiRouter({ services, middleware, limiters, config, db });
  const serveStatic = createStaticHandler(config.publicDir);

  const server = http.createServer(async (req, res) => {
    const start = Date.now();
    try {
      applySecurityHeaders(res, config);
      const corsOk = applyCors(req, res, config);
      if (!corsOk) {
        return sendJson(res, 403, { success: false, error: 'CORS origin not allowed.' });
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }

      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname.startsWith('/api/') || url.pathname === '/healthz' || url.pathname === '/readyz') {
        await apiRouter.handle(req, res, url);
      } else {
        const served = serveStatic(req, res, url.pathname);
        if (!served) {
          sendJson(res, 404, { success: false, error: 'Not found.' });
        }
      }
    } catch (err) {
      const safe = toSafeHttpError(err, config.isProd);
      if (safe.statusCode >= 500) {
        logger.error('Request failed', { method: req.method, url: req.url, err: err?.message, stack: err?.stack });
      }
      if (!res.headersSent) {
        sendJson(res, safe.statusCode, safe.body);
      } else {
        res.end();
      }
    } finally {
      if (!config.isTest && req.url !== '/healthz') {
        logger.debug('http_request', {
          method: req.method,
          path: (req.url || '').split('?')[0],
          status: res.statusCode,
          ms: Date.now() - start
        });
      }
    }
  });

  // Production keep-alive tuning for high concurrency
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  server.requestTimeout = 30000;
  server.maxConnections = 20000;

  let cleanupTimer = null;
  if (!overrides.disableBackgroundJobs) {
    cleanupTimer = setInterval(() => {
      try {
        const purged = authService.purgeExpiredSessions();
        if (purged > 0) logger.info('Purged expired sessions', { purged });
      } catch (err) {
        logger.error('Session cleanup failed', { err: err.message });
      }
    }, config.sessionCleanupIntervalMs);
    cleanupTimer.unref();
  }

  async function close() {
    if (cleanupTimer) {
      clearInterval(cleanupTimer);
      cleanupTimer = null;
    }
    await new Promise((resolve) => {
      if (server.listening) server.close(() => resolve());
      else resolve();
    });
    if (!overrides.db) {
      checkpointWal(db);
      db.close();
    }
  }

  return { server, db, config, logger, services, close };
}

module.exports = { createApp };
