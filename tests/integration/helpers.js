'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../../src/server');
const { seedDatabase } = require('../../src/db/seed');

async function startTestServer(extraOverrides = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ed-bts-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const uploadDir = path.join(tmpDir, 'uploads');
  const backupDir = path.join(tmpDir, 'backups');

  const app = createApp({
    nodeEnv: 'test',
    port: 0,
    host: '127.0.0.1',
    dbPath,
    uploadDir,
    backupDir,
    cookieSecure: false,
    silent: true,
    disableBackgroundJobs: true,
    rateLimitMaxGlobal: 5000,
    rateLimitMaxAuth: 100,
    rateLimitMaxUpload: 100,
    ...extraOverrides
  });

  const adminPassword = 'TestMaster!Password2026';
  seedDatabase(app.db, {
    adminUsername: 'masteradmin',
    adminPassword,
    adminFullName: 'Test Master Admin'
  });

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const addr = app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function api(pathname, { method = 'GET', body, cookie, csrfToken, bearer } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    const res = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const setCookie = res.headers.get('set-cookie') || '';
    const ct = res.headers.get('content-type') || '';
    let data = null;
    if (ct.includes('application/json')) {
      data = await res.json();
    } else {
      data = Buffer.from(await res.arrayBuffer());
    }
    return { status: res.status, headers: res.headers, setCookie, data };
  }

  async function loginAs(username, password) {
    const r = await api('/api/v1/auth/login', {
      method: 'POST',
      body: { username, password }
    });
    const cookie = (r.setCookie || '').split(';')[0];
    return { ...r, cookie, csrfToken: r.data?.csrfToken || '' };
  }

  async function cleanup() {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return { app, baseUrl, tmpDir, adminPassword, api, loginAs, cleanup };
}

module.exports = { startTestServer };
