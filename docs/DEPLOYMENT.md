# Deployment & Infrastructure Guide

## 1. Local / Bare-Metal Node.js 22 Deployment

```bash
cp .env.example .env
# Edit .env: set NODE_ENV=production, COOKIE_SECURE=true (behind TLS), BOOTSTRAP_ADMIN_PASSWORD
npm run db:migrate
npm run db:seed
npm start
```

## 2. Docker Deployment

```bash
export BOOTSTRAP_ADMIN_PASSWORD='YourStrongPassword!2026'
docker compose up -d --build
curl -fsS http://127.0.0.1:3000/readyz
```

The container runs as non-root `appuser`, exposes port `3000`, persists runtime DB/uploads/backups in the `app_data` volume, and defines a built-in `/healthz` healthcheck.

## 3. Reverse Proxy (Nginx + TLS)

Always terminate TLS in front of the app in production and enable `COOKIE_SECURE=true` and `TRUST_PROXY=true`:

```nginx
upstream edelivery_bts {
  server 127.0.0.1:3000;
  keepalive 256;
}

server {
  listen 443 ssl http2;
  server_name bts.example.com;

  client_max_body_size 15m;

  location / {
    proxy_pass http://edelivery_bts;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

## 4. High-Concurrency OS Tuning (5,000–10,000 Concurrent Users)

On Linux hosts running high-concurrency production workloads or k6 load tests:

```bash
# Increase file descriptor limits (/etc/security/limits.conf)
* soft nofile 65536
* hard nofile 65536

# Kernel socket tuning (/etc/sysctl.conf)
net.core.somaxconn = 65535
net.ipv4.ip_local_port_range = 1024 65535
net.ipv4.tcp_tw_reuse = 1
net.ipv4.tcp_max_syn_backlog = 16384
```

For multi-instance horizontal scaling beyond single-node SQLite capacity:
1. Provision PostgreSQL 16 (`docker compose --profile postgres up -d postgres`) + PgBouncer transaction pooling.
2. Externalize rate limiting and session cache to Redis.
3. Store photo proofs in S3-compatible object storage.
4. Run multiple Node.js worker pods behind a load balancer with `/readyz` checks.
