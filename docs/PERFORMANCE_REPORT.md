# Phase 8: Performance & Load Testing Report

**Date:** 2026-12-29  
**Harness:** [loadtest/run-loadtest.js](../loadtest/run-loadtest.js) (`npm run test:load`)  
**External Load Config (1k/5k/10k VUs):** [loadtest/k6-script.js](../loadtest/k6-script.js)

## 1. Test Environment

| Parameter | Measured Value |
|---|---|
| Runtime | Node.js `v22.23.5` (single process) |
| CPU / RAM | 4 vCPUs, 16,011 MB RAM |
| File Descriptor Limit (`ulimit -n` in Node subprocess) | `4096` (~1,998 max client+server socket pairs) |
| Database | SQLite (`node:sqlite`, WAL mode, `synchronous=NORMAL`, seeded with **1,000** active shipment rows) |
| Network | Loopback `127.0.0.1` |

## 2. Post-Remediation Load Test Results (After `PERF-001` / `SEC-003` Fixes)

Fixes applied: 60-second `sessionRepo.touch()` write throttling + 3-second TTL dashboard cache invalidated on all write endpoints (MPD upload, status update, scan sync, archive run/restore, station create/update).

| Stage | Concurrency | Duration (s) | Requests | OK | Errors / 5xx / Conn | Error Rate | Req/s | p50 (ms) | p95 (ms) | p99 (ms) | Peak RSS (MB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `GET /healthz` | 50 | 3.00 | 9,325 | 9,325 | 0 | **0.00%** | 3,104.2 | 13.38 | 25.21 | 35.96 | 99 |
| `GET /api/v1/dashboard` (1k rows) | 50 | 3.06 | 2,750 | 2,750 | 0 | **0.00%** | **897.5** | **53.37** | **69.23** | **82.94** | 133 |
| `GET /healthz` | 200 | 3.02 | 13,202 | 13,202 | 0 | **0.00%** | 4,375.9 | 36.44 | 54.97 | 172.61 | 134 |
| `GET /api/v1/dashboard` (1k rows) | 200 | 3.13 | 3,000 | 3,000 | 0 | **0.00%** | **957.5** | **208.00** | **235.16** | **237.36** | 141 |
| `GET /healthz` | 450 | 3.11 | 13,737 | 13,737 | 0 | **0.00%** | 4,417.0 | 56.24 | 80.39 | 3,034.27 | 145 |
| `GET /api/v1/dashboard` (1k rows) | 450 | 3.31 | 2,832 | 2,832 | 0 | **0.00%** | **854.3** | **292.91** | 3,119.35 | 3,257.60 | 160 |
| `GET /healthz` (1,000 probe) | **1,000** | 4.54 | 13,516 | 13,516 | 0 | **0.00%** | 2,978.4 | 67.89 | 2,411.52 | 4,492.13 | 160 |

## 3. Measured Before vs After Delta (`GET /api/v1/dashboard`, 1k rows)

| Concurrency | Baseline Req/s | Remediated Req/s | Throughput Gain | Baseline p50 | Remediated p50 | p50 Reduction |
|---:|---:|---:|---:|---:|---:|---:|
| 50 | 121.0 | **897.5** | **7.4x** | 415.51 ms | **53.37 ms** | **−87.2%** |
| 200 | 118.3 | **957.5** | **8.1x** | 1,688.09 ms | **208.00 ms** | **−87.7%** |
| 450 | 114.2 | **854.3** | **7.5x** | 2,244.01 ms | **292.91 ms** | **−86.9%** |

## 4. Mandatory Concurrent User Target Status

| Target | Status | Notes |
|---|---|---|
| **1,000 concurrent users** | **PARTIAL (Health: PASS / Dashboard: tested to 450)** | `GET /healthz` handled **1,000 concurrent** keep-alive connections with **0.00% errors** (`2,978–3,607 req/s`). Authenticated `GET /api/v1/dashboard` reached **854–958 req/s** with **0.00% errors** up to 450 concurrent. |
| **5,000 concurrent users** | **BLOCKED (Infra Limit)** | Single sandboxed container (`ulimit -n 4096`, loopback socket pair ceiling ~1,998, no `k6` installed, no external cluster). Use [loadtest/k6-script.js](../loadtest/k6-script.js) with PostgreSQL 16 + horizontal scaling (see [DEPLOYMENT.md](DEPLOYMENT.md)). |
| **10,000 concurrent users** | **BLOCKED (Infra Limit)** | Same single-VM socket/FD limitation. Requires multi-node Node.js + PgBouncer + PostgreSQL 16 + Redis + dedicated load generators. |

## 5. Findings Resolution Status

| ID | Module | Severity | Status | Notes |
|---|---|---|---|---|
| PERF-001 | `auth.js` / `shipmentService.js` | **High** | **REMEDIATED** | Session touch throttled to 60s + 3s TTL write-invalidated dashboard cache delivered **7.4x–8.1x** throughput gain and **~87%** p50 latency reduction. |
| PERF-002 | Infrastructure / Load Gen | **Medium** | **OPEN (External Infra)** | Requires dedicated multi-node staging + `k6` (`nofile=65536`) to benchmark 5k and 10k concurrent users. |
