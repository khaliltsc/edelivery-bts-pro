'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync } = require('node:child_process');
const { createApp } = require('../src/server');
const { seedDatabase } = require('../src/db/seed');

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(2));
}

function getUlimitNoFile() {
  try {
    return execSync('ulimit -n', { shell: '/bin/bash' }).toString().trim();
  } catch {
    return 'unknown';
  }
}

async function runStage({ name, host, port, path: reqPath, headers, concurrency, durationMs, agent }) {
  const latencies = [];
  let ok = 0;
  let errors = 0;
  let status429 = 0;
  let status5xx = 0;
  let connErrors = 0;
  const deadline = Date.now() + durationMs;
  const startedAt = Date.now();

  function oneRequest() {
    return new Promise((resolve) => {
      const t0 = performance.now();
      const req = http.request({ host, port, path: reqPath, method: 'GET', headers, agent }, (res) => {
        res.resume();
        res.on('end', () => {
          const ms = performance.now() - t0;
          latencies.push(ms);
          if (res.statusCode >= 200 && res.statusCode < 300) ok++;
          else if (res.statusCode === 429) status429++;
          else if (res.statusCode >= 500) status5xx++;
          else errors++;
          resolve();
        });
      });
      req.setTimeout(10000, () => {
        req.destroy(new Error('timeout'));
      });
      req.on('error', () => {
        connErrors++;
        resolve();
      });
      req.end();
    });
  }

  const workers = Array.from({ length: concurrency }, async () => {
    while (Date.now() < deadline) {
      await oneRequest();
    }
  });
  await Promise.all(workers);

  const elapsedSec = (Date.now() - startedAt) / 1000;
  latencies.sort((a, b) => a - b);
  const total = ok + errors + status429 + status5xx + connErrors;
  const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

  return {
    stage: name,
    concurrency,
    durationSec: Number(elapsedSec.toFixed(2)),
    totalRequests: total,
    ok,
    errors,
    status429,
    status5xx,
    connErrors,
    errorRatePct: total > 0 ? Number((((errors + status5xx + connErrors) / total) * 100).toFixed(2)) : 0,
    rps: Number((total / Math.max(elapsedSec, 0.001)).toFixed(1)),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    rssMb: memMb
  };
}

async function main() {
  const nofile = getUlimitNoFile();
  const maxSafeSockets = Number.isFinite(Number(nofile)) ? Math.max(50, Math.floor((Number(nofile) - 100) / 2)) : 400;
  console.log(JSON.stringify({
    env: {
      node: process.version,
      cpus: os.cpus().length,
      totalMemMb: Math.round(os.totalmem() / (1024 * 1024)),
      ulimitNoFile: nofile,
      singleVmMaxPairSockets: maxSafeSockets
    }
  }));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ed-bts-load-'));
  const app = createApp({
    nodeEnv: 'production',
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(tmpDir, 'load.sqlite'),
    uploadDir: path.join(tmpDir, 'uploads'),
    backupDir: path.join(tmpDir, 'backups'),
    cookieSecure: false,
    silent: true,
    disableBackgroundJobs: true,
    rateLimitMaxGlobal: 500000,
    rateLimitMaxAuth: 50000
  });

  const adminPw = 'LoadTest!Pass2026';
  seedDatabase(app.db, { adminUsername: 'loadadmin', adminPassword: adminPw });

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();

  // Log in and seed 1,000 realistic shipments
  const loginRes = await fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'loadadmin', password: adminPw })
  });
  const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
  const { csrfToken } = await loginRes.json();

  const records = Array.from({ length: 1000 }, (_, i) => ({
    trackingId: `LOAD-AWB-${String(i + 1).padStart(5, '0')}`,
    associateName: `Associate ${(i % 25) + 1}`,
    associateId: `DA${String((i % 25) + 1).padStart(3, '0')}`,
    sellerName: `Seller ${(i % 40) + 1}`,
    amount: 250 + (i % 20) * 100,
    btsStatus: i % 3 === 0 ? 'BTS Done' : 'Pending'
  }));
  await fetch(`http://127.0.0.1:${port}/api/v1/shipments/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ stationId: 'STN_20261209_224824', fileName: 'load_1000.json', records })
  });

  const agent = new http.Agent({ keepAlive: true, maxSockets: 2000 });
  const results = [];

  try {
    // Test safe in-process concurrency levels up to VM FD limit
    const levels = [50, 200, Math.min(450, maxSafeSockets)];
    for (const c of levels) {
      results.push(await runStage({
        name: `GET /healthz (${c} concurrent)`,
        host: '127.0.0.1',
        port,
        path: '/healthz',
        headers: {},
        concurrency: c,
        durationMs: 3000,
        agent
      }));
      results.push(await runStage({
        name: `GET /api/v1/dashboard (${c} concurrent, 1k rows)`,
        host: '127.0.0.1',
        port,
        path: '/api/v1/dashboard?stationId=STN_20261209_224824&date=ALL&pageSize=50',
        headers: { Cookie: cookie },
        concurrency: c,
        durationMs: 3000,
        agent
      }));
    }

    // Also probe 1,000 concurrent attempt to record actual VM FD ceiling honestly
    results.push(await runStage({
      name: 'GET /healthz (1000 concurrent probe)',
      host: '127.0.0.1',
      port,
      path: '/healthz',
      headers: {},
      concurrency: 1000,
      durationMs: 3000,
      agent
    }));

    console.log(JSON.stringify({ results }, null, 2));
  } finally {
    agent.destroy();
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
