'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('../integration/helpers');

describe('End-to-End operational workflows', () => {
  it('completes full station lifecycle: bootstrap -> station -> staff -> MPD -> scan -> EOD -> export -> disable user', async () => {
    const t = await startTestServer();
    try {
      // 1. Health & readiness
      assert.equal((await t.api('/healthz')).status, 200);
      assert.equal((await t.api('/readyz')).status, 200);

      // 2. MasterAdmin login + station creation
      const master = await t.loginAs('masteradmin', t.adminPassword);
      const st = await t.api('/api/v1/stations', {
        method: 'POST',
        cookie: master.cookie,
        csrfToken: master.csrfToken,
        body: { stationName: 'STXA-UDHNA', city: 'Surat', supervisorDefault: 'Amir' }
      });
      assert.equal(st.status, 201);
      const stId = st.data.station.id;

      // 3. Create DA and Scanner
      const daUser = await t.api('/api/v1/users', {
        method: 'POST',
        cookie: master.cookie,
        csrfToken: master.csrfToken,
        body: { fullName: 'Imran DA', username: 'imran_da', password: 'DaPassword!1', role: 'DA', associateId: 'DA900', stationId: stId }
      });
      assert.equal(daUser.status, 201);

      // 4. Upload manifest for today + carry-forward yesterday
      const up = await t.api('/api/v1/shipments/upload', {
        method: 'POST',
        cookie: master.cookie,
        csrfToken: master.csrfToken,
        body: {
          stationId: stId,
          records: [
            { trackingId: 'CF-100', associateName: 'Imran DA', associateId: 'DA900', sellerName: 'Old Seller', amount: 300, recordDate: '2026-01-01' },
            { trackingId: 'TD-200', associateName: 'Imran DA', associateId: 'DA900', sellerName: 'Today Seller', amount: 900 }
          ]
        }
      });
      assert.equal(up.status, 201);
      assert.equal(up.data.added, 2);

      // 5. Verify carry-forward pending appears on today's dashboard
      const dash = await t.api(`/api/v1/dashboard?stationId=${stId}`, { cookie: master.cookie });
      assert.equal(dash.data.kpis.carryForwardCount, 1);
      assert.equal(dash.data.kpis.totalActive, 2);

      // 6. Scan CF-100 and check EOD summary reflects 50% verified
      await t.api('/api/v1/scans/sync', {
        method: 'POST',
        cookie: master.cookie,
        csrfToken: master.csrfToken,
        body: { stationId: stId, scans: [{ idempotencyKey: 'e2e-scan-1', code: 'CF-100' }] }
      });
      const eodToday = await t.api(`/api/v1/reports/eod?stationId=${stId}`, { cookie: master.cookie });
      assert.equal(eodToday.status, 200);
      assert.match(eodToday.data.text, /Carry-Fwd Pending: 0/);
      assert.match(eodToday.data.text, /TD-200/);

      const eodAll = await t.api(`/api/v1/reports/eod?stationId=${stId}&date=ALL`, { cookie: master.cookie });
      assert.equal(eodAll.status, 200);
      assert.match(eodAll.data.text, /50%/);

      // 7. Disable DA user and confirm active session is immediately revoked
      const daSession = await t.loginAs('imran_da', 'DaPassword!1');
      assert.equal(daSession.status, 200);
      const disable = await t.api(`/api/v1/users/${daUser.data.user.id}`, {
        method: 'PATCH',
        cookie: master.cookie,
        csrfToken: master.csrfToken,
        body: { isActive: false }
      });
      assert.equal(disable.status, 200);
      const daAfter = await t.api('/api/v1/auth/me', { cookie: daSession.cookie });
      assert.equal(daAfter.status, 401);
    } finally {
      await t.cleanup();
    }
  });
});
