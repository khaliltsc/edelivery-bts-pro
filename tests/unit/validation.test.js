'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeTrackingId,
  isStrictIsoDate,
  validateUsername,
  validatePasswordPolicy,
  validateAmount,
  validateRole,
  validateStationName,
  sanitizeText,
  validateImageMagicBytes
} = require('../../src/utils/validation');

describe('validation utils', () => {
  it('normalizes tracking IDs consistently', () => {
    assert.equal(normalizeTrackingId('  awb-123 456\r\n '), 'AWB123456');
    assert.equal(normalizeTrackingId(''), '');
    assert.equal(normalizeTrackingId(null), '');
  });

  it('validates strict calendar ISO dates', () => {
    assert.equal(isStrictIsoDate('2026-12-29'), true);
    assert.equal(isStrictIsoDate('2026-02-29'), false);
    assert.equal(isStrictIsoDate('2026-13-01'), false);
    assert.equal(isStrictIsoDate('29-12-2026'), false);
    assert.equal(isStrictIsoDate('ALL'), false);
  });

  it('enforces username and password policies', () => {
    assert.equal(validateUsername('rahul_scan').ok, true);
    assert.equal(validateUsername('ab').ok, false);
    assert.equal(validateUsername('bad user!').ok, false);
    assert.equal(validatePasswordPolicy('weak').ok, false);
    assert.equal(validatePasswordPolicy('AllLowerCase1').ok, true);
    assert.equal(validatePasswordPolicy('12345678').ok, false);
  });

  it('validates amounts, roles, station names, and text sanitization', () => {
    assert.equal(validateAmount('1,250.50'), 1250.5);
    assert.equal(validateAmount(-10), null);
    assert.equal(validateAmount('abc'), null);
    assert.equal(validateRole('SuperAdmin'), 'SuperAdmin');
    assert.equal(validateRole('masteradmin'), 'MasterAdmin');
    assert.equal(validateRole('Root'), null);
    assert.equal(validateStationName('STXA-PANDESARA').ok, true);
    assert.equal(validateStationName('A').ok, false);
    assert.equal(sanitizeText('  Hello\x00World  ', 20), 'HelloWorld');
  });

  it('validates real image magic bytes (PNG, JPEG, WebP) and rejects spoofs', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    const webp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ');
    const fakeSvg = Buffer.from('<svg onload=alert(1)></svg>');
    assert.equal(validateImageMagicBytes(png), 'image/png');
    assert.equal(validateImageMagicBytes(jpg), 'image/jpeg');
    assert.equal(validateImageMagicBytes(webp), 'image/webp');
    assert.equal(validateImageMagicBytes(fakeSvg), null);
  });
});
