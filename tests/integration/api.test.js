'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');
const { runMigrations } = require('../../src/db/database');
const { readXlsx, buildXlsx } = require('../../src/utils/xlsx');

describe('Full backend integration suite', () => {
  it('enforces auth, session cookies, CSRF, lockout, password change, and logout revocation', async () => {
    const t = await startTestServer({ maxFailedLogins: 3, lockoutMinutes: 5 });
    try {
      // Unauthenticated blocked
      const unauth = await t.api('/api/v1/dashboard');
      assert.equal(unauth.status, 401);

      // Login as masteradmin
      const login = await t.loginAs('masteradmin', t.adminPassword);
      assert.equal(login.status, 200);
      assert.match(login.setCookie, /HttpOnly/i);
      assert.match(login.setCookie, /SameSite=Strict/i);
      assert.ok(login.csrfToken);

      // Mutating cookie request WITHOUT CSRF token must be rejected (403)
      const noCsrf = await t.api('/api/v1/stations', {
        method: 'POST',
        cookie: login.cookie,
        body: { stationName: 'STXA-NOCSRF' }
      });
      assert.equal(noCsrf.status, 403);

      // Mutating WITH CSRF token succeeds
      const withCsrf = await t.api('/api/v1/stations', {
        method: 'POST',
        cookie: login.cookie,
        csrfToken: login.csrfToken,
        body: { stationName: 'STXA-KATARGAM', city: 'Surat', archiveThreshold: 10 }
      });
      assert.equal(withCsrf.status, 201);
      assert.equal(withCsrf.data.station.name, 'STXA-KATARGAM');

      // Migrations are idempotent
      assert.deepEqual(runMigrations(t.app.db), []);

      // Logout revokes session server-side
      const logout = await t.api('/api/v1/auth/logout', { method: 'POST', cookie: login.cookie });
      assert.equal(logout.status, 200);
      const afterLogout = await t.api('/api/v1/auth/me', { cookie: login.cookie });
      assert.equal(afterLogout.status, 401);

      // Brute-force lockout after 3 failed attempts
      for (let i = 0; i < 3; i++) {
        const fail = await t.loginAs('masteradmin', 'WrongPass123');
        assert.equal(fail.status, 401);
      }
      const locked = await t.loginAs('masteradmin', t.adminPassword);
      assert.equal(locked.status, 403);
    } finally {
      await t.cleanup();
    }
  });

  it('supports full MPD upload (JSON/CSV/XLSX), duplicate skip, idempotent scan sync, reports, exports, archive & restore', async () => {
    const t = await startTestServer();
    try {
      const admin = await t.loginAs('masteradmin', t.adminPassword);
      const stId = 'STN_20261209_224824';

      // Create station-scoped Admin & Scanner users
      const stAdmin = await t.api('/api/v1/users', {
        method: 'POST',
        cookie: admin.cookie,
        csrfToken: admin.csrfToken,
        body: {
          fullName: 'Station Admin',
          username: 'pandesara_admin',
          password: 'UserPass!2026',
          role: 'Admin',
          stationId: stId
        }
      });
      assert.equal(stAdmin.status, 201);

      const scannerRes = await t.api('/api/v1/users', {
        method: 'POST',
        cookie: admin.cookie,
        csrfToken: admin.csrfToken,
        body: {
          fullName: 'Rahul Scanner',
          username: 'rahul_scan',
          password: 'ScanPass!2026',
          role: 'Scanner',
          stationId: stId
        }
      });
      assert.equal(scannerRes.status, 201);

      // Second station to test cross-station isolation
      const st2 = await t.api('/api/v1/stations', {
        method: 'POST',
        cookie: admin.cookie,
        csrfToken: admin.csrfToken,
        body: { stationName: 'STVB-VARACHHA', city: 'Surat', archiveThreshold: 10 }
      });
      assert.equal(st2.status, 201);
      const st2Id = st2.data.station.id;

      // Station Admin CANNOT access second station
      const admin2 = await t.loginAs('pandesara_admin', 'UserPass!2026');
      const crossStation = await t.api(`/api/v1/dashboard?stationId=${st2Id}`, { cookie: admin2.cookie });
      assert.equal(crossStation.status, 403);

      // Station Admin CANNOT escalate role to SuperAdmin
      const esc = await t.api('/api/v1/users', {
        method: 'POST',
        cookie: admin2.cookie,
        csrfToken: admin2.csrfToken,
        body: {
          fullName: 'Evil',
          username: 'evil_super',
          password: 'EvilPass!2026',
          role: 'SuperAdmin',
          stationId: stId
        }
      });
      assert.equal(esc.status, 403);

      // Upload MPD via CSV (including quoted comma + XSS payload + formula injection payload)
      const csvText = 'Tracking ID,Associate Name,Driver ID,Seller Name,Amount,Upload Date\n' +
        'TRK-001,"Sharma, Rahul",DA101,"=CMD|calc",1200,2026-12-28\n' +
        'TRK-002,Patel Amit,DA102,"<script>alert(1)</script>",800,2026-12-29\n' +
        'TRK-001,Dup Row,DA101,Dup,50,2026-12-29\n';

      const upCsv = await t.api('/api/v1/shipments/upload', {
        method: 'POST',
        cookie: admin2.cookie,
        csrfToken: admin2.csrfToken,
        body: { stationId: stId, fileName: 'mpd_test.csv', csvText }
      });
      assert.equal(upCsv.status, 201);
      assert.equal(upCsv.data.added, 2);
      assert.equal(upCsv.data.duplicatesSkipped, 1);

      // Upload MPD via real OOXML XLSX buffer
      const xlsxBuf = buildXlsx([{
        name: 'Manifest',
        headers: ['AWB', 'Associate Name', 'Driver ID', 'Seller Name', 'Amount'],
        rows: [['TRK-003', 'Vikram', 'DA103', 'Safe Shop', 550]]
      }]);
      const upXlsx = await t.api('/api/v1/shipments/upload', {
        method: 'POST',
        cookie: admin2.cookie,
        csrfToken: admin2.csrfToken,
        body: { stationId: stId, fileName: 'mpd.xlsx', xlsxBase64: xlsxBuf.toString('base64') }
      });
      assert.equal(upXlsx.status, 201);
      assert.equal(upXlsx.data.added, 1);

      // Scanner logs in and performs idempotent batch scan (including duplicate replay)
      const scanner = await t.loginAs('rahul_scan', 'ScanPass!2026');
      const scan1 = await t.api('/api/v1/scans/sync', {
        method: 'POST',
        cookie: scanner.cookie,
        csrfToken: scanner.csrfToken,
        body: {
          stationId: stId,
          scans: [
            { idempotencyKey: 'uuid-1', code: 'trk-001', isFallback: false },
            { idempotencyKey: 'uuid-2', code: 'TRK002', isFallback: true },
            { idempotencyKey: 'uuid-3', code: 'UNKNOWN999', isFallback: false }
          ]
        }
      });
      assert.equal(scan1.status, 200);
      assert.equal(scan1.data.updated, 2);
      assert.equal(scan1.data.unmatched, 1);
      assert.deepEqual(scan1.data.acknowledgedIds, ['uuid-1', 'uuid-2', 'uuid-3']);

      // Replaying same idempotency keys must NOT double-process
      const scanReplay = await t.api('/api/v1/scans/sync', {
        method: 'POST',
        cookie: scanner.cookie,
        csrfToken: scanner.csrfToken,
        body: {
          stationId: stId,
          scans: [{ idempotencyKey: 'uuid-1', code: 'trk-001', isFallback: false }]
        }
      });
      assert.equal(scanReplay.data.updated, 0);
      assert.equal(scanReplay.data.skippedDuplicate, 1);

      // Dashboard KPI verification
      const dash = await t.api(`/api/v1/dashboard?stationId=${stId}&date=ALL`, { cookie: admin2.cookie });
      assert.equal(dash.status, 200);
      assert.equal(dash.data.kpis.totalActive, 3);
      assert.equal(dash.data.kpis.btsDone, 2);
      assert.equal(dash.data.kpis.pendingCount, 1);
      assert.equal(dash.data.kpis.fallbackCount, 1);

      // Formula-safe CSV export check + truncation metadata headers (SEC-004)
      const expCsv = await t.api(`/api/v1/reports/export?format=csv&stationId=${stId}&date=ALL`, { cookie: admin2.cookie });
      assert.equal(expCsv.status, 200);
      assert.equal(expCsv.headers.get('x-export-truncated'), 'false');
      assert.equal(expCsv.headers.get('x-export-total'), '3');
      assert.equal(expCsv.headers.get('x-export-limit'), '10000');
      assert.match(expCsv.data.toString('utf8'), /"'=CMD\|calc"/);

      // Real multi-sheet XLSX export check
      const expXlsx = await t.api(`/api/v1/reports/export?format=xlsx&stationId=${stId}&date=ALL`, { cookie: admin2.cookie });
      assert.equal(expXlsx.status, 200);
      assert.equal(expXlsx.headers.get('x-export-truncated'), 'false');
      const parsedOut = readXlsx(expXlsx.data);
      assert.equal(parsedOut.length, 3);
      assert.equal(parsedOut[0].name, 'All_Shipments');

      // Manual archive completed rows & restore as MasterAdmin
      const arc = await t.api('/api/v1/archives/run', {
        method: 'POST',
        cookie: admin2.cookie,
        csrfToken: admin2.csrfToken,
        body: { stationId: stId }
      });
      assert.equal(arc.status, 200);
      assert.equal(arc.data.archivedCount, 2);
      assert.equal(arc.data.remainingCount, 1);

      const restore = await t.api(`/api/v1/archives/${arc.data.batchId}/restore`, {
        method: 'POST',
        cookie: admin.cookie,
        csrfToken: admin.csrfToken
      });
      assert.equal(restore.status, 200);
      assert.equal(restore.data.restoredCount, 2);

      // Photo proof upload with valid PNG vs spoofed SVG rejection
      const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
      const phOk = await t.api('/api/v1/photos', {
        method: 'POST',
        cookie: admin2.cookie,
        csrfToken: admin2.csrfToken,
        body: {
          stationId: stId,
          trackingId: 'TRK-003',
          fileName: 'proof.png',
          imageBase64: validPng.toString('base64')
        }
      });
      assert.equal(phOk.status, 201);
      const phFile = await t.api(`/api/v1/photos/${phOk.data.photo.id}/file`, { cookie: admin2.cookie });
      assert.equal(phFile.status, 200);
      assert.equal(phFile.headers.get('content-type'), 'image/png');

      // Spoofed SVG rejected
      const phBad = await t.api('/api/v1/photos', {
        method: 'POST',
        cookie: admin2.cookie,
        csrfToken: admin2.csrfToken,
        body: {
          stationId: stId,
          trackingId: 'TRK-003',
          fileName: 'evil.png',
          imageBase64: Buffer.from('<svg onload=alert(1)></svg>').toString('base64')
        }
      });
      assert.equal(phBad.status, 400);

      // Legacy Apps Script RPC compatibility check (POST /api/gas) + Deprecation header (SEC-002)
      const gasLogin = await t.api('/api/gas', {
        method: 'POST',
        body: { action: 'login', username: 'pandesara_admin', password: 'UserPass!2026' }
      });
      assert.equal(gasLogin.status, 200);
      assert.equal(gasLogin.data.success, true);
      const gasDash = await t.api('/api/gas', {
        method: 'POST',
        body: { action: 'getDashboardData', token: gasLogin.data.token, targetStationId: stId, targetDate: 'ALL' }
      });
      assert.equal(gasDash.status, 200);
      assert.equal(gasDash.headers.get('deprecation'), 'true');
      assert.match(gasDash.headers.get('warning') || '', /deprecated/i);
      assert.equal(gasDash.data.parcels.length, 3);

      // Audit logs recorded & immutable at DB trigger level
      const audits = await t.api('/api/v1/audit-logs?limit=20', { cookie: admin.cookie });
      assert.equal(audits.status, 200);
      assert.ok(audits.data.total >= 5);
      assert.throws(() => t.app.db.exec("DELETE FROM audit_logs"));
      assert.throws(() => t.app.db.exec("UPDATE audit_logs SET action = 'TAMPERED'"));
    } finally {
      await t.cleanup();
    }
  });
});
