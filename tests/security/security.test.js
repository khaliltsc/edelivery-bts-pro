'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('../integration/helpers');

describe('Security assessment checks', () => {
  it('enforces strict CSP, security headers, path traversal defense, SQLi safety, and rate limits', async () => {
    const t = await startTestServer({ rateLimitMaxAuth: 3, rateLimitWindowMs: 60000 });
    try {
      const root = await fetch(`${t.baseUrl}/`);
      assert.equal(root.status, 200);
      assert.match(root.headers.get('content-security-policy') || '', /script-src 'self'/);
      assert.equal(root.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(root.headers.get('x-frame-options'), 'DENY');

      // Ensure served HTML has zero inline event handlers or external CDN scripts
      const html = await root.text();
      assert.equal(/\sonclick=/i.test(html), false, 'Inline onclick handler found in public/index.html');
      assert.equal(/https?:\/\//i.test(html.match(/<script[^>]+>/gi)?.join(' ') || ''), false, 'External script URL found');

      // Path traversal blocked
      const trav1 = await fetch(`${t.baseUrl}/../package.json`);
      assert.ok([400, 403, 404].includes(trav1.status));
      const trav2 = await fetch(`${t.baseUrl}/%2e%2e/src/index.js`);
      assert.ok([400, 403, 404].includes(trav2.status));

      // SQL injection payload in search & sortBy rejected/parameterized cleanly
      const admin = await t.loginAs('masteradmin', t.adminPassword);
      const sqli = await t.api(
        `/api/v1/dashboard?search=${encodeURIComponent("' OR 1=1; DROP TABLE shipments; --")}&sortBy=${encodeURIComponent('trackingId; DROP TABLE users')}`,
        { cookie: admin.cookie }
      );
      assert.equal(sqli.status, 200);
      const tableCheck = t.app.db.prepare("SELECT COUNT(*) AS cnt FROM shipments").get();
      assert.equal(typeof tableCheck.cnt, 'number');

      // Rate limiter enforces 429 on auth endpoint
      await t.loginAs('nobody', 'bad');
      await t.loginAs('nobody', 'bad');
      const limited = await t.loginAs('nobody', 'bad');
      assert.equal(limited.status, 429);
      assert.ok(limited.headers.get('retry-after'));
    } finally {
      await t.cleanup();
    }
  });

  it('bounds rate-limiter bucket memory via maxKeys eviction (SEC-001)', () => {
    const { SlidingWindowRateLimiter } = require('../../src/middleware/rateLimit');
    const limiter = new SlidingWindowRateLimiter({ windowMs: 60000, max: 5, maxKeys: 50 });
    for (let i = 0; i < 200; i++) {
      limiter.consume(`spoofed-ip-${i}`);
    }
    assert.ok(limiter.buckets.size <= 50, `Expected <= 50 buckets, got ${limiter.buckets.size}`);
  });
});
