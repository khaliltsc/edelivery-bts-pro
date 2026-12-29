// k6 distributed load test for 1,000 / 5,000 / 10,000 concurrent virtual users.
// Usage:
//   BASE_URL=https://staging.example.com USERNAME=loaduser PASSWORD=... k6 run -e TARGET=1000 loadtest/k6-script.js
//   BASE_URL=https://staging.example.com USERNAME=loaduser PASSWORD=... k6 run -e TARGET=5000 loadtest/k6-script.js
//   BASE_URL=https://staging.example.com USERNAME=loaduser PASSWORD=... k6 run -e TARGET=10000 loadtest/k6-script.js

import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3000';
const TARGET = Number(__ENV.TARGET || 1000);

export const options = {
  scenarios: {
    ramping_users: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: Math.round(TARGET * 0.25) },
        { duration: '2m', target: TARGET },
        { duration: '3m', target: TARGET },
        { duration: '1m', target: 0 }
      ],
      gracefulRampDown: '30s'
    }
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500', 'p(99)<1200']
  }
};

export function setup() {
  const res = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ username: __ENV.USERNAME, password: __ENV.PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  check(res, { 'login ok': (r) => r.status === 200 });
  const body = res.json();
  return { csrfToken: body.csrfToken, cookies: res.cookies };
}

export default function (data) {
  const dash = http.get(`${BASE_URL}/api/v1/dashboard?date=ALL&pageSize=50`);
  check(dash, { 'dashboard 200': (r) => r.status === 200 });
  sleep(1);
}
