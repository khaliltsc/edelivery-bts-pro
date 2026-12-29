'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function createStaticHandler(publicDir) {
  const rootResolved = path.resolve(publicDir);
  const cache = new Map();

  function loadAsset(filePath) {
    const stat = fs.statSync(filePath);
    const cached = cache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached;
    }
    const raw = fs.readFileSync(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const etag = '"' + crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16) + '"';
    const compressible = /\.(html|css|js|json|svg)$/i.test(ext) && raw.length > 512;
    const gzip = compressible ? zlib.gzipSync(raw) : null;
    const entry = { raw, gzip, mime, etag, mtimeMs: stat.mtimeMs, size: stat.size, ext };
    cache.set(filePath, entry);
    return entry;
  }

  return function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      res.writeHead(400);
      res.end('Bad Request');
      return true;
    }

    if (decoded.includes('\0') || decoded.includes('..')) {
      res.writeHead(403);
      res.end('Forbidden');
      return true;
    }

    let relPath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
    let candidate = path.resolve(rootResolved, relPath);
    if (!candidate.startsWith(rootResolved + path.sep) && candidate !== rootResolved) {
      res.writeHead(403);
      res.end('Forbidden');
      return true;
    }

    if (!fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
      // SPA fallback only for extension-less routes
      if (!path.extname(relPath)) {
        candidate = path.join(rootResolved, 'index.html');
      } else {
        return false;
      }
    }
    if (!fs.existsSync(candidate)) return false;

    const asset = loadAsset(candidate);
    if (req.headers['if-none-match'] === asset.etag) {
      res.writeHead(304, { ETag: asset.etag });
      res.end();
      return true;
    }

    const acceptGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
    const body = (acceptGzip && asset.gzip) ? asset.gzip : asset.raw;
    const headers = {
      'Content-Type': asset.mime,
      'Content-Length': body.length,
      ETag: asset.etag,
      'Cache-Control': asset.ext === '.html' ? 'no-cache' : 'public, max-age=3600'
    };
    if (acceptGzip && asset.gzip) {
      headers['Content-Encoding'] = 'gzip';
      headers.Vary = 'Accept-Encoding';
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') res.end();
    else res.end(body);
    return true;
  };
}

module.exports = { createStaticHandler };
