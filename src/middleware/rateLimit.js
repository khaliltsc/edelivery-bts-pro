'use strict';
const { TooManyRequestsError } = require('../utils/errors');

class SlidingWindowRateLimiter {
  constructor({ windowMs, max, maxKeys = 10000 }) {
    this.windowMs = windowMs;
    this.max = max;
    this.maxKeys = maxKeys;
    this.buckets = new Map();
    this.lastCleanup = Date.now();
  }

  consume(key) {
    const now = Date.now();
    if (now - this.lastCleanup > this.windowMs) {
      this.cleanup(now);
    }
    const cutoff = now - this.windowMs;
    let hits = this.buckets.get(key);
    if (!hits) {
      if (this.buckets.size >= this.maxKeys) {
        this.cleanup(now);
        if (this.buckets.size >= this.maxKeys) {
          const oldestKey = this.buckets.keys().next().value;
          if (oldestKey !== undefined) this.buckets.delete(oldestKey);
        }
      }
      hits = [];
      this.buckets.set(key, hits);
    }
    while (hits.length > 0 && hits[0] <= cutoff) {
      hits.shift();
    }
    if (hits.length >= this.max) {
      const retryAfterSec = Math.max(1, Math.ceil((hits[0] + this.windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    hits.push(now);
    return { allowed: true, remaining: Math.max(0, this.max - hits.length), retryAfterSec: 0 };
  }

  cleanup(now = Date.now()) {
    const cutoff = now - this.windowMs;
    for (const [key, hits] of this.buckets.entries()) {
      while (hits.length > 0 && hits[0] <= cutoff) hits.shift();
      if (hits.length === 0) this.buckets.delete(key);
    }
    this.lastCleanup = now;
  }

  enforce(key, res) {
    const status = this.consume(key);
    if (res && !res.headersSent) {
      res.setHeader('X-RateLimit-Limit', String(this.max));
      res.setHeader('X-RateLimit-Remaining', String(status.remaining));
    }
    if (!status.allowed) {
      if (res && !res.headersSent) {
        res.setHeader('Retry-After', String(status.retryAfterSec));
      }
      throw new TooManyRequestsError(`Rate limit exceeded. Retry in ${status.retryAfterSec}s.`);
    }
  }
}

module.exports = { SlidingWindowRateLimiter };
