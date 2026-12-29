'use strict';
const path = require('node:path');
const fs = require('node:fs');

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!Object.prototype.hasOwnProperty.call(process.env, key)) {
      process.env[key] = val;
    }
  }
}

function intEnv(name, fallback, min = 1, max = Number.MAX_SAFE_INTEGER) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return n;
}

function boolEnv(name, fallback = false) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase());
}

function loadConfig(overrides = {}) {
  const rootDir = path.resolve(__dirname, '..', '..');
  if (overrides.loadEnv !== false) {
    loadDotEnv(path.join(rootDir, '.env'));
  }

  const nodeEnv = overrides.nodeEnv || process.env.NODE_ENV || 'development';
  const dbPathRaw = overrides.dbPath || process.env.DB_PATH || './data/edelivery.sqlite';
  const uploadDirRaw = overrides.uploadDir || process.env.UPLOAD_DIR || './data/uploads';
  const backupDirRaw = overrides.backupDir || process.env.BACKUP_DIR || './data/backups';

  const corsRaw = overrides.corsAllowedOrigins !== undefined
    ? overrides.corsAllowedOrigins
    : (process.env.CORS_ALLOWED_ORIGINS || '');

  const corsAllowedOrigins = String(corsRaw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    rootDir,
    nodeEnv,
    isProd: nodeEnv === 'production',
    isTest: nodeEnv === 'test',
    port: overrides.port !== undefined ? overrides.port : intEnv('PORT', 3000, 0, 65535),
    host: overrides.host || process.env.HOST || '0.0.0.0',
    dbPath: dbPathRaw === ':memory:' ? ':memory:' : path.resolve(rootDir, dbPathRaw),
    uploadDir: path.resolve(rootDir, uploadDirRaw),
    backupDir: path.resolve(rootDir, backupDirRaw),
    publicDir: path.join(rootDir, 'public'),
    cookieSecure: overrides.cookieSecure !== undefined
      ? Boolean(overrides.cookieSecure)
      : boolEnv('COOKIE_SECURE', nodeEnv === 'production'),
    cookieName: 'ed_session',
    sessionTtlHours: overrides.sessionTtlHours || intEnv('SESSION_TTL_HOURS', 12, 1, 168),
    maxFailedLogins: overrides.maxFailedLogins || intEnv('MAX_FAILED_LOGINS', 5, 1, 50),
    lockoutMinutes: overrides.lockoutMinutes || intEnv('LOCKOUT_MINUTES', 15, 1, 1440),
    corsAllowedOrigins,
    rateLimitWindowMs: overrides.rateLimitWindowMs || intEnv('RATE_LIMIT_WINDOW_MS', 60000, 1000, 3600000),
    rateLimitMaxGlobal: overrides.rateLimitMaxGlobal || intEnv('RATE_LIMIT_MAX_GLOBAL', 300, 5, 1000000),
    rateLimitMaxAuth: overrides.rateLimitMaxAuth || intEnv('RATE_LIMIT_MAX_AUTH', 15, 3, 100000),
    rateLimitMaxUpload: overrides.rateLimitMaxUpload || intEnv('RATE_LIMIT_MAX_UPLOAD', 20, 2, 100000),
    maxJsonBodyBytes: overrides.maxJsonBodyBytes || intEnv('MAX_JSON_BODY_BYTES', 10 * 1024 * 1024, 1024, 50 * 1024 * 1024),
    maxUploadImageBytes: overrides.maxUploadImageBytes || intEnv('MAX_UPLOAD_IMAGE_BYTES', 5 * 1024 * 1024, 1024, 20 * 1024 * 1024),
    defaultTimezone: overrides.defaultTimezone || process.env.DEFAULT_TIMEZONE || 'Asia/Kolkata',
    defaultArchiveThreshold: overrides.defaultArchiveThreshold || intEnv('DEFAULT_ARCHIVE_THRESHOLD', 10000, 10, 1000000),
    sessionCleanupIntervalMs: overrides.sessionCleanupIntervalMs || intEnv('SESSION_CLEANUP_INTERVAL_MS', 300000, 1000, 86400000),
    trustProxy: overrides.trustProxy !== undefined ? Boolean(overrides.trustProxy) : boolEnv('TRUST_PROXY', false)
  };
}

module.exports = { loadConfig };
