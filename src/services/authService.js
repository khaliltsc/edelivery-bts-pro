'use strict';
const { generateToken, hashToken, verifyPassword, hashPassword, generateId } = require('../utils/crypto');
const { sanitizeText, validatePasswordPolicy } = require('../utils/validation');
const { BadRequestError, UnauthorizedError, ForbiddenError } = require('../utils/errors');

function createAuthService({ userRepo, sessionRepo, auditService, config }) {
  function login({ username, password, ipAddress = '', userAgent = '' }) {
    const cleanUser = sanitizeText(username, 64);
    if (!cleanUser || typeof password !== 'string' || !password) {
      throw new BadRequestError('Username and password are required.');
    }

    const user = userRepo.findByUsername(cleanUser);
    if (!user || !user.is_active) {
      auditService.log({
        actor: { username: cleanUser, role: 'anonymous' },
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        ipAddress,
        metadata: { reason: 'unknown_or_inactive' },
        severity: 'WARN'
      });
      throw new UnauthorizedError('Invalid username or password.');
    }

    const now = new Date();
    const nowIso = now.toISOString();
    if (user.locked_until && user.locked_until > nowIso) {
      auditService.log({
        actor: { id: user.id, username: user.username, role: user.role, stationId: user.station_id },
        action: 'AUTH_LOGIN_BLOCKED_LOCKED',
        entityType: 'user',
        entityId: user.id,
        ipAddress,
        severity: 'WARN'
      });
      throw new ForbiddenError('Account is temporarily locked due to repeated failed login attempts. Try again later.');
    }

    const ok = verifyPassword(password, user.password_hash, user.password_salt);
    if (!ok) {
      const nextAttempts = Number(user.failed_attempts || 0) + 1;
      let lockedUntil = null;
      if (nextAttempts >= config.maxFailedLogins) {
        lockedUntil = new Date(now.getTime() + config.lockoutMinutes * 60 * 1000).toISOString();
      }
      userRepo.recordLoginFailure(user.id, nextAttempts, lockedUntil, nowIso);
      auditService.log({
        actor: { id: user.id, username: user.username, role: user.role, stationId: user.station_id },
        action: lockedUntil ? 'AUTH_ACCOUNT_LOCKED' : 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        entityId: user.id,
        ipAddress,
        metadata: { failedAttempts: nextAttempts },
        severity: lockedUntil ? 'CRITICAL' : 'WARN'
      });
      throw new UnauthorizedError('Invalid username or password.');
    }

    userRepo.recordLoginSuccess(user.id, nowIso);

    const token = generateToken(32);
    const csrfToken = generateToken(24);
    const expiresAt = new Date(now.getTime() + config.sessionTtlHours * 3600 * 1000).toISOString();
    const sessionId = generateId('SES');

    sessionRepo.create({
      id: sessionId,
      tokenHash: hashToken(token),
      csrfToken,
      userId: user.id,
      ipAddress,
      userAgent,
      expiresAt,
      createdAt: nowIso,
      lastSeenAt: nowIso
    });

    const safeUser = {
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      role: user.role,
      associateId: user.associate_id || '',
      supervisorName: user.supervisor_name || '',
      stationId: user.station_id || 'ALL',
      mustChangePassword: Boolean(user.must_change_password)
    };

    auditService.log({
      actor: safeUser,
      action: 'AUTH_LOGIN_SUCCESS',
      entityType: 'session',
      entityId: sessionId,
      ipAddress,
      severity: 'INFO'
    });

    return { token, csrfToken, expiresAt, user: safeUser };
  }

  function logout({ ctx, ipAddress = '' }) {
    if (ctx?.session?.id) {
      sessionRepo.revokeById(ctx.session.id);
      auditService.log({
        actor: ctx.user,
        action: 'AUTH_LOGOUT',
        entityType: 'session',
        entityId: ctx.session.id,
        ipAddress,
        severity: 'INFO'
      });
    }
    return { success: true };
  }

  function changePassword({ ctx, currentPassword, newPassword, ipAddress = '' }) {
    const user = userRepo.findById(ctx.user.id);
    if (!user) throw new UnauthorizedError('User not found.');
    if (!verifyPassword(String(currentPassword || ''), user.password_hash, user.password_salt)) {
      throw new BadRequestError('Current password is incorrect.');
    }
    const pCheck = validatePasswordPolicy(newPassword);
    if (!pCheck.ok) throw new BadRequestError(pCheck.error);
    if (currentPassword === newPassword) {
      throw new BadRequestError('New password must be different from the current password.');
    }
    const { hash, salt } = hashPassword(newPassword);
    userRepo.updatePassword(user.id, hash, salt, new Date().toISOString());
    // Revoke other active sessions on password change
    sessionRepo.revokeByUser(user.id);

    // Issue fresh session token
    const token = generateToken(32);
    const csrfToken = generateToken(24);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + config.sessionTtlHours * 3600 * 1000).toISOString();
    sessionRepo.create({
      id: generateId('SES'),
      tokenHash: hashToken(token),
      csrfToken,
      userId: user.id,
      ipAddress,
      userAgent: '',
      expiresAt,
      createdAt: now.toISOString(),
      lastSeenAt: now.toISOString()
    });

    auditService.log({
      actor: ctx.user,
      action: 'AUTH_PASSWORD_CHANGED',
      entityType: 'user',
      entityId: user.id,
      ipAddress,
      severity: 'INFO'
    });

    return { success: true, token, csrfToken, expiresAt, message: 'Password updated successfully.' };
  }

  function purgeExpiredSessions() {
    return sessionRepo.purgeExpired();
  }

  return { login, logout, changePassword, purgeExpiredSessions };
}

module.exports = { createAuthService };
