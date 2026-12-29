'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  hashPassword,
  verifyPassword,
  generateToken,
  hashToken,
  generateId,
  timingSafeEqualStr
} = require('../../src/utils/crypto');

describe('crypto utils', () => {
  it('hashes and verifies passwords with unique random salts', () => {
    const h1 = hashPassword('Str0ng!Pass#2026');
    const h2 = hashPassword('Str0ng!Pass#2026');
    assert.ok(h1.salt && h1.hash);
    assert.notEqual(h1.salt, h2.salt);
    assert.notEqual(h1.hash, h2.hash);
    assert.equal(verifyPassword('Str0ng!Pass#2026', h1.hash, h1.salt), true);
    assert.equal(verifyPassword('Wrong!Pass#2026', h1.hash, h1.salt), false);
    assert.equal(verifyPassword('', h1.hash, h1.salt), false);
  });

  it('generates opaque tokens and deterministic SHA-256 hashes', () => {
    const t1 = generateToken(32);
    const t2 = generateToken(32);
    assert.ok(t1.length >= 42);
    assert.notEqual(t1, t2);
    assert.equal(hashToken(t1).length, 64);
    assert.equal(hashToken(t1), hashToken(t1));
    assert.notEqual(hashToken(t1), hashToken(t2));
  });

  it('generates prefixed unique IDs and compares strings in constant time', () => {
    const id1 = generateId('STN');
    const id2 = generateId('STN');
    assert.match(id1, /^STN_/);
    assert.notEqual(id1, id2);
    assert.equal(timingSafeEqualStr('abc123', 'abc123'), true);
    assert.equal(timingSafeEqualStr('abc123', 'abc124'), false);
    assert.equal(timingSafeEqualStr('abc', 'abcd'), false);
  });
});
