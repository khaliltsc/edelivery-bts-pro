'use strict';

const REDACT_KEYS = /password|token|secret|authorization|cookie|csrf|hash|salt/i;

function redact(value, depth = 0) {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = REDACT_KEYS.test(k) ? '[REDACTED]' : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

function createLogger(options = {}) {
  const silent = Boolean(options.silent);
  const level = options.level || 'info';
  const weights = { debug: 10, info: 20, warn: 30, error: 40 };
  const minWeight = weights[level] || 20;

  function emit(lvl, msg, meta) {
    if (silent || (weights[lvl] || 20) < minWeight) return;
    const entry = {
      ts: new Date().toISOString(),
      level: lvl,
      msg: String(msg),
      ...(meta ? { meta: redact(meta) } : {})
    };
    const stream = lvl === 'error' ? process.stderr : process.stdout;
    stream.write(JSON.stringify(entry) + '\n');
  }

  return {
    debug: (m, meta) => emit('debug', m, meta),
    info: (m, meta) => emit('info', m, meta),
    warn: (m, meta) => emit('warn', m, meta),
    error: (m, meta) => emit('error', m, meta)
  };
}

module.exports = { createLogger, redact };
