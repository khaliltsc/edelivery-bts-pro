'use strict';
const { hashToken, timingSafeEqualStr } = require('../utils/crypto');
const { UnauthorizedError, ForbiddenError } = require('../utils/errors');

const ROLES = ['MasterAdmin', 'SuperAdmin', 'Admin', 'SubAdmin', 'Scanner', 'DA'];

const ROLE_RANK = {
  MasterAdmin: 6,
  SuperAdmin: 5,
  Admin: 4,
  SubAdmin: 3,
  Scanner: 2,
  DA: 1
};

const ROLE_PERMISSIONS = {
  MasterAdmin: ['*'],
  SuperAdmin: [
    'dashboard:read', 'shipment:read', 'shipment:write', 'mpd:upload',
    'scan:write', 'scan:reopen', 'report:read', 'report:export',
    'photo:read', 'photo:upload', 'archive:run', 'archive:restore',
    'user:read', 'user:create', 'user:update',
    'station:read', 'station:create', 'station:update',
    'audit:read', 'settings:read'
  ],
  Admin: [
    'dashboard:read', 'shipment:read', 'shipment:write', 'mpd:upload',
    'scan:write', 'scan:reopen', 'report:read', 'report:export',
    'photo:read', 'photo:upload', 'archive:run',
    'user:read', 'user:create', 'user:update', 'station:read'
  ],
  SubAdmin: [
    'dashboard:read', 'shipment:read', 'shipment:write', 'mpd:upload',
    'scan:write', 'report:read', 'report:export',
    'photo:read', 'photo:upload',
    'user:read', 'user:create', 'station:read'
  ],
  Scanner: [
    'dashboard:read', 'shipment:read', 'scan:write',
    'photo:read', 'report:read', 'station:read'
  ],
  DA: [
    'dashboard:read', 'shipment:read', 'photo:read', 'photo:upload',
    'report:read', 'station:read'
  ]
};

function isTopAdmin(role) {
  return role === 'MasterAdmin' || role === 'SuperAdmin';
}

function isAnyAdmin(role) {
  return (ROLE_RANK[role] || 0) >= ROLE_RANK.SubAdmin;
}

function canAssignRole(actorRole, targetRole) {
  const actorRank = ROLE_RANK[actorRole] || 0;
  const targetRank = ROLE_RANK[targetRole] || 0;
  if (!actorRank || !targetRank) return false;
  if (actorRole === 'MasterAdmin') return true;
  if (actorRank < ROLE_RANK.SubAdmin) return false;
  return targetRank < actorRank;
}

function canAccessStation(user, stationId) {
  if (!user) return false;
  if (isTopAdmin(user.role) || user.stationId === 'ALL') return true;
  if (!stationId || stationId === 'ALL') return false;
  return String(user.stationId) === String(stationId);
}

function hasPermission(role, permission) {
  const perms = ROLE_PERMISSIONS[role];
  if (!perms) return false;
  return perms.includes('*') || perms.includes(permission);
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  const parts = String(cookieHeader).split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function extractAuthToken(req, config, bodyToken) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return { token: t, source: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[config.cookieName]) {
    return { token: cookies[config.cookieName], source: 'cookie' };
  }
  if (bodyToken && typeof bodyToken === 'string') {
    return { token: bodyToken.trim(), source: 'legacy_body' };
  }
  return { token: '', source: 'none' };
}

function createAuthMiddleware({ sessionRepo, userRepo, config }) {
  function authenticate(req, bodyToken = '', options = {}) {
    const { requireCsrf = true } = options;
    const { token, source } = extractAuthToken(req, config, bodyToken);
    if (!token) throw new UnauthorizedError('Authentication required.');

    const session = sessionRepo.findActiveByTokenHash(hashToken(token));
    if (!session) throw new UnauthorizedError('Invalid or expired session.');

    const user = userRepo.findById(session.user_id);
    if (!user || !user.is_active) throw new UnauthorizedError('Account is inactive or unavailable.');

    const method = (req.method || 'GET').toUpperCase();
    const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    if (requireCsrf && source === 'cookie' && isMutating) {
      const providedCsrf = String(req.headers['x-csrf-token'] || '');
      if (!providedCsrf || !timingSafeEqualStr(providedCsrf, session.csrf_token)) {
        throw new ForbiddenError('Invalid or missing CSRF token.');
      }
    }

    const lastSeenMs = session.last_seen_at ? Date.parse(session.last_seen_at) : 0;
    if (!Number.isFinite(lastSeenMs) || (Date.now() - lastSeenMs) >= 60000) {
      sessionRepo.touch(session.id);
    }

    return {
      user: {
        id: user.id,
        username: user.username,
        fullName: user.full_name,
        role: user.role,
        associateId: user.associate_id || '',
        supervisorName: user.supervisor_name || '',
        stationId: user.station_id || 'ALL',
        mustChangePassword: Boolean(user.must_change_password)
      },
      session: {
        id: session.id,
        csrfToken: session.csrf_token,
        expiresAt: session.expires_at,
        source
      }
    };
  }

  function requirePermission(ctx, permission) {
    if (!ctx || !ctx.user || !hasPermission(ctx.user.role, permission)) {
      throw new ForbiddenError(`Permission denied: ${permission}`);
    }
  }

  function requireStationAccess(ctx, targetStationId) {
    if (!ctx || !ctx.user) throw new UnauthorizedError('Authentication required.');
    if (!targetStationId || targetStationId === 'ALL') {
      if (!isTopAdmin(ctx.user.role)) {
        return ctx.user.stationId;
      }
      return 'ALL';
    }
    if (!canAccessStation(ctx.user, targetStationId)) {
      throw new ForbiddenError('You do not have access to the requested station.');
    }
    return targetStationId;
  }

  return { authenticate, requirePermission, requireStationAccess };
}

module.exports = {
  ROLES,
  ROLE_RANK,
  ROLE_PERMISSIONS,
  isTopAdmin,
  isAnyAdmin,
  canAssignRole,
  canAccessStation,
  hasPermission,
  parseCookies,
  extractAuthToken,
  createAuthMiddleware
};
