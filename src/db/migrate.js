'use strict';
const { loadConfig } = require('../config/env');
const { openDatabase, runMigrations } = require('./database');

if (require.main === module) {
  const config = loadConfig();
  const db = openDatabase(config.dbPath);
  const applied = runMigrations(db);
  db.close();
  console.log(JSON.stringify({
    success: true,
    dbPath: config.dbPath,
    appliedMigrations: applied
  }));
}

module.exports = { runMigrations };
