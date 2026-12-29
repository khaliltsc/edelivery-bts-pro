'use strict';
const { hashPassword, generateId } = require('../utils/crypto');
const { sanitizeText, validateUsername, validatePasswordPolicy, validateRole } = require('../utils/validation');
const { BadRequestError, ConflictError, ForbiddenError, NotFoundError } = require('../utils/errors');
const { canAssignRole, isTopAdmin } = require('../middleware/auth');

function createUserService({ userRepo, stationRepo, sessionRepo, auditService }) {
  function listUsers({ ctx, stationId }) {
    const scopeStation = isTopAdmin(ctx.user.role)
      ? (stationId && stationId !== 'ALL' ? stationId : undefined)
      : ctx.user.stationId;
    return userRepo.listSafe(scopeStation);
  }

  function createUser({ ctx, payload, ipAddress = '' }) {
    const uCheck = validateUsername(payload.username);
    if (!uCheck.ok) throw new BadRequestError(uCheck.error);
    const pCheck = validatePasswordPolicy(payload.password);
    if (!pCheck.ok) throw new BadRequestError(pCheck.error);

    const role = validateRole(payload.role || 'Scanner');
    if (!role) throw new BadRequestError('Invalid role specified.');
    if (!canAssignRole(ctx.user.role, role)) {
      throw new ForbiddenError(`Role '${ctx.user.role}' is not permitted to create '${role}' accounts.`);
    }

    if (userRepo.findByUsername(uCheck.value)) {
      throw new ConflictError(`Username '${uCheck.value}' is already taken.`);
    }

    let stationId = sanitizeText(payload.stationId, 80);
    if (!isTopAdmin(ctx.user.role)) {
      // Non-top admins are strictly locked to their own station
      stationId = ctx.user.stationId;
    } else if (!stationId) {
      stationId = isTopAdmin(role) ? 'ALL' : '';
    }
    if (stationId !== 'ALL') {
      if (!stationId || !stationRepo.findById(stationId)) {
        throw new BadRequestError('Please select a valid station.');
      }
    }

    const now = new Date().toISOString();
    const { hash, salt } = hashPassword(pCheck.value);
    const created = userRepo.create({
      id: generateId('USR'),
      username: uCheck.value,
      fullName: sanitizeText(payload.fullName, 120) || uCheck.value,
      passwordHash: hash,
      passwordSalt: salt,
      role,
      associateId: sanitizeText(payload.associateId, 64),
      supervisorName: sanitizeText(payload.supervisorName, 120),
      stationId,
      mustChangePassword: Boolean(payload.mustChangePassword),
      createdAt: now,
      updatedAt: now
    });

    auditService.log({
      actor: ctx.user,
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: created.id,
      stationId,
      ipAddress,
      metadata: { username: created.username, role: created.role, stationId },
      severity: 'INFO'
    });
    return created;
  }

  function updateUser({ ctx, id, payload, ipAddress = '' }) {
    const existing = userRepo.findById(id);
    if (!existing) throw new NotFoundError('User not found.');
    if (!isTopAdmin(ctx.user.role) && existing.station_id !== ctx.user.stationId) {
      throw new ForbiddenError('Cannot modify users outside your station.');
    }
    if (ctx.user.role !== 'MasterAdmin' && !canAssignRole(ctx.user.role, existing.role) && existing.id !== ctx.user.id) {
      throw new ForbiddenError('Cannot modify an account with equal or higher privileges.');
    }

    const nextRole = payload.role !== undefined ? validateRole(payload.role) : existing.role;
    if (!nextRole) throw new BadRequestError('Invalid role specified.');
    if (nextRole !== existing.role && !canAssignRole(ctx.user.role, nextRole)) {
      throw new ForbiddenError(`Role '${ctx.user.role}' cannot assign role '${nextRole}'.`);
    }

    let nextStationId = existing.station_id;
    if (payload.stationId !== undefined && isTopAdmin(ctx.user.role)) {
      const s = sanitizeText(payload.stationId, 80);
      if (s !== 'ALL' && !stationRepo.findById(s)) {
        throw new BadRequestError('Invalid station ID.');
      }
      nextStationId = s;
    }

    const nextActive = payload.isActive !== undefined ? Boolean(payload.isActive) : Boolean(existing.is_active);
    if (existing.id === ctx.user.id && !nextActive) {
      throw new BadRequestError('You cannot deactivate your own account.');
    }

    const now = new Date().toISOString();
    const updated = userRepo.updateProfile(id, {
      fullName: payload.fullName !== undefined ? sanitizeText(payload.fullName, 120) : existing.full_name,
      role: nextRole,
      associateId: payload.associateId !== undefined ? sanitizeText(payload.associateId, 64) : existing.associate_id,
      supervisorName: payload.supervisorName !== undefined ? sanitizeText(payload.supervisorName, 120) : existing.supervisor_name,
      stationId: nextStationId,
      isActive: nextActive,
      updatedAt: now
    });

    if (payload.resetPassword) {
      const pCheck = validatePasswordPolicy(payload.resetPassword);
      if (!pCheck.ok) throw new BadRequestError(pCheck.error);
      const { hash, salt } = hashPassword(pCheck.value);
      userRepo.updatePassword(id, hash, salt, now);
      sessionRepo.revokeByUser(id);
    }

    if (!nextActive) {
      sessionRepo.revokeByUser(id);
    }

    auditService.log({
      actor: ctx.user,
      action: 'USER_UPDATED',
      entityType: 'user',
      entityId: id,
      stationId: nextStationId,
      ipAddress,
      metadata: {
        role: nextRole,
        isActive: nextActive,
        passwordReset: Boolean(payload.resetPassword)
      },
      severity: !nextActive || payload.resetPassword ? 'WARN' : 'INFO'
    });
    return updated;
  }

  return { listUsers, createUser, updateUser };
}

module.exports = { createUserService };
