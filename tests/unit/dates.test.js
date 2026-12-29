'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { getTodayIso, formatIstTimestamp, isCompletedStatus, computeCarryForward } = require('../../src/utils/dates');

describe('dates and status utils', () => {
  it('returns strict YYYY-MM-DD in Asia/Kolkata timezone', () => {
    const dt = new Date('2026-12-28T20:00:00Z'); // 2026-12-29 01:30 IST
    assert.equal(getTodayIso(dt, 'Asia/Kolkata'), '2026-12-29');
    const ts = formatIstTimestamp(dt, 'Asia/Kolkata');
    assert.match(ts, /29\/12\/2026|2026/);
  });

  it('classifies completed vs pending BTS statuses accurately', () => {
    assert.equal(isCompletedStatus('BTS Done'), true);
    assert.equal(isCompletedStatus('Fallback Resolved'), true);
    assert.equal(isCompletedStatus('Verified'), true);
    assert.equal(isCompletedStatus('Pending'), false);
    assert.equal(isCompletedStatus('Exception'), false);
    assert.equal(isCompletedStatus(''), false);
  });

  it('computes carry-forward flag correctly relative to active date', () => {
    assert.equal(computeCarryForward('2026-12-28', '2026-12-29'), true);
    assert.equal(computeCarryForward('2026-12-29', '2026-12-29'), false);
    assert.equal(computeCarryForward('2026-12-28', 'ALL'), false);
  });
});
