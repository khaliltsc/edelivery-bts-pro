'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  ROLES,
  ROLE_RANK,
  isTopAdmin,
  isAnyAdmin,
  canAssignRole,
  canAccessStation,
  hasPermission
} = require('../../src/middleware/auth');

describe('RBAC permissions and station scoping', () => {
  it('orders role hierarchy strictly', () => {
    assert.ok(ROLE_RANK.MasterAdmin > ROLE_RANK.SuperAdmin);
    assert.ok(ROLE_RANK.SuperAdmin > ROLE_RANK.Admin);
    assert.ok(ROLE_RANK.Admin > ROLE_RANK.SubAdmin);
    assert.ok(ROLE_RANK.SubAdmin > ROLE_RANK.Scanner);
    assert.ok(ROLE_RANK.Scanner > ROLE_RANK.DA);
    assert.equal(ROLES.length, 6);
  });

  it('prevents privilege escalation on role assignment', () => {
    assert.equal(canAssignRole('MasterAdmin', 'MasterAdmin'), true);
    assert.equal(canAssignRole('SuperAdmin', 'MasterAdmin'), false);
    assert.equal(canAssignRole('SuperAdmin', 'Admin'), true);
    assert.equal(canAssignRole('Admin', 'Admin'), false);
    assert.equal(canAssignRole('Admin', 'SubAdmin'), true);
    assert.equal(canAssignRole('SubAdmin', 'Scanner'), true);
    assert.equal(canAssignRole('SubAdmin', 'SubAdmin'), false);
    assert.equal(canAssignRole('Scanner', 'DA'), false);
  });

  it('enforces station scoping and admin checks', () => {
    assert.equal(isTopAdmin('MasterAdmin'), true);
    assert.equal(isTopAdmin('Admin'), false);
    assert.equal(isAnyAdmin('SubAdmin'), true);
    assert.equal(isAnyAdmin('Scanner'), false);

    assert.equal(canAccessStation({ role: 'MasterAdmin', stationId: 'ALL' }, 'STN_B'), true);
    assert.equal(canAccessStation({ role: 'SuperAdmin', stationId: 'ALL' }, 'STN_B'), true);
    assert.equal(canAccessStation({ role: 'Admin', stationId: 'STN_A' }, 'STN_A'), true);
    assert.equal(canAccessStation({ role: 'Admin', stationId: 'STN_A' }, 'STN_B'), false);
    assert.equal(canAccessStation({ role: 'DA', stationId: 'STN_A' }, 'STN_B'), false);
  });

  it('enforces module permissions accurately', () => {
    assert.equal(hasPermission('MasterAdmin', 'station:create'), true);
    assert.equal(hasPermission('Admin', 'station:create'), false);
    assert.equal(hasPermission('Admin', 'mpd:upload'), true);
    assert.equal(hasPermission('Scanner', 'mpd:upload'), false);
    assert.equal(hasPermission('Scanner', 'scan:write'), true);
    assert.equal(hasPermission('DA', 'photo:upload'), true);
    assert.equal(hasPermission('DA', 'user:create'), false);
    assert.equal(hasPermission('SuperAdmin', 'audit:read'), true);
  });
});
