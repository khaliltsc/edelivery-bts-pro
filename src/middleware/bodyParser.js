'use strict';
const { BadRequestError, PayloadTooLargeError } = require('../utils/errors');

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const contentLen = Number.parseInt(req.headers['content-length'] || '', 10);
    if (Number.isFinite(contentLen) && contentLen > maxBytes) {
      req.resume();
      return fail(new PayloadTooLargeError(`Payload exceeds limit of ${maxBytes} bytes.`));
    }

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        req.resume();
        fail(new PayloadTooLargeError(`Payload exceeds limit of ${maxBytes} bytes.`));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });

    req.on('error', (err) => fail(err));
  });
}

async function readJsonBody(req, maxBytes) {
  const raw = await readRawBody(req, maxBytes);
  if (raw.length === 0) return {};
  try {
    const parsed = JSON.parse(raw.toString('utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new BadRequestError('JSON request body must be an object.');
    }
    return parsed;
  } catch (err) {
    if (err.isOperational) throw err;
    throw new BadRequestError('Malformed JSON payload.');
  }
}

module.exports = { readRawBody, readJsonBody };
