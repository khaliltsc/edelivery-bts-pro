'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { backup: sqliteBackup } = require('node:sqlite');
const { loadConfig } = require('../config/env');
const { openDatabase } = require('./database');
const { sha256Buffer } = require('../utils/crypto');

async function performBackup(config = loadConfig()) {
  if (config.dbPath === ':memory:') {
    throw new Error('Cannot back up an in-memory database.');
  }
  fs.mkdirSync(config.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destPath = path.join(config.backupDir, `edelivery-backup-${stamp}.sqlite`);
  const db = openDatabase(config.dbPath);
  try {
    await sqliteBackup(db, destPath);
  } finally {
    db.close();
  }
  const verifyDb = openDatabase(destPath);
  let integrity = 'unknown';
  try {
    integrity = verifyDb.prepare('PRAGMA integrity_check;').get().integrity_check;
  } finally {
    verifyDb.close();
  }
  const fileBuf = fs.readFileSync(destPath);
  return {
    backupPath: destPath,
    sizeBytes: fileBuf.length,
    sha256: sha256Buffer(fileBuf),
    integrity
  };
}

if (require.main === module) {
  performBackup()
    .then((result) => console.log(JSON.stringify({ success: true, ...result }, null, 2)))
    .catch((err) => {
      console.error(JSON.stringify({ success: false, error: err.message }));
      process.exit(1);
    });
}

module.exports = { performBackup };
