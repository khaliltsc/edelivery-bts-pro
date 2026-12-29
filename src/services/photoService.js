'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { generateId, sha256Buffer } = require('../utils/crypto');
const {
  normalizeTrackingId,
  sanitizeText,
  validateAmount,
  validateImageMagicBytes,
  mimeToExtension
} = require('../utils/validation');
const { BadRequestError, NotFoundError, PayloadTooLargeError } = require('../utils/errors');

function createPhotoService({ photoRepo, shipmentRepo, auditService, config }) {
  fs.mkdirSync(config.uploadDir, { recursive: true });

  function uploadPhoto({ ctx, stationId, payload, ipAddress = '' }) {
    const rawTid = sanitizeText(payload.trackingId || payload.awb, 100);
    const normTid = normalizeTrackingId(rawTid);
    if (!normTid) throw new BadRequestError('Tracking ID / AWB is required.');

    const rawBase64 = String(payload.imageBase64 || payload.photoBase64 || '').trim();
    if (!rawBase64) throw new BadRequestError('Image payload is required.');
    const stripped = rawBase64.replace(/^data:[^;]+;base64,/, '');

    // Reject obvious oversized base64 before allocating full decode buffer
    if (stripped.length > Math.ceil(config.maxUploadImageBytes * 1.4)) {
      throw new PayloadTooLargeError(`Image exceeds max allowed size (${config.maxUploadImageBytes} bytes).`);
    }
    const buf = Buffer.from(stripped, 'base64');
    if (buf.length === 0 || buf.length > config.maxUploadImageBytes) {
      throw new BadRequestError('Invalid or oversized image file.');
    }

    const detectedMime = validateImageMagicBytes(buf);
    if (!detectedMime) {
      throw new BadRequestError('Unsupported image format. Only valid JPEG, PNG, and WebP images are permitted.');
    }

    const ext = mimeToExtension(detectedMime);
    const id = generateId('PHO');
    const fileKey = `${id}${ext}`;
    const resolvedPath = path.resolve(config.uploadDir, fileKey);
    if (!resolvedPath.startsWith(path.resolve(config.uploadDir) + path.sep)) {
      throw new BadRequestError('Invalid upload path.');
    }

    fs.writeFileSync(resolvedPath, buf, { flag: 'wx' });

    const shipment = shipmentRepo.findByStationAndNorm(stationId, normTid);
    const amt = validateAmount(payload.amount);
    const record = photoRepo.create({
      id,
      shipmentId: shipment ? shipment.id : null,
      stationId,
      normalizedTrackingId: normTid,
      sellerName: sanitizeText(payload.sellerName, 180) || (shipment?.seller_name || ''),
      amount: amt === null ? 0 : amt,
      address: sanitizeText(payload.address, 300) || (shipment?.address || ''),
      uploadedBy: ctx.user.id,
      fileKey,
      originalName: path.basename(sanitizeText(payload.fileName, 120) || `proof${ext}`),
      mimeType: detectedMime,
      fileSize: buf.length,
      sha256Hash: sha256Buffer(buf),
      remarks: sanitizeText(payload.remarks, 300),
      createdAt: new Date().toISOString()
    });

    auditService.log({
      actor: ctx.user,
      action: 'PHOTO_PROOF_UPLOADED',
      entityType: 'photo_proof',
      entityId: record.id,
      stationId,
      ipAddress,
      metadata: { trackingId: normTid, mimeType: detectedMime, fileSize: buf.length },
      severity: 'INFO'
    });

    return {
      id: record.id,
      trackingId: record.trackingId,
      stationId: record.stationId,
      stationName: record.stationName,
      sellerName: record.sellerName,
      amount: record.amount,
      address: record.address,
      mimeType: record.mimeType,
      fileSize: record.fileSize,
      remarks: record.remarks,
      createdAt: record.createdAt
    };
  }

  function listPhotos(stationId, limit = 100) {
    return photoRepo.list(stationId, limit);
  }

  function getPhotoFile(id) {
    const rec = photoRepo.findById(id);
    if (!rec) throw new NotFoundError('Photo proof not found.');
    const safeKey = path.basename(rec.fileKey);
    const filePath = path.resolve(config.uploadDir, safeKey);
    if (!filePath.startsWith(path.resolve(config.uploadDir) + path.sep) || !fs.existsSync(filePath)) {
      throw new NotFoundError('Photo file missing from storage.');
    }
    return {
      meta: rec,
      buffer: fs.readFileSync(filePath)
    };
  }

  return { uploadPhoto, listPhotos, getPhotoFile };
}

module.exports = { createPhotoService };
