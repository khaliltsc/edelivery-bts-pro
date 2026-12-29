'use strict';
const { loadConfig } = require('../config/env');
const { openDatabase, runMigrations } = require('./database');
const { hashPassword, generateToken, generateId } = require('../utils/crypto');
const { validateUsername, validatePasswordPolicy } = require('../utils/validation');

function seedDatabase(db, options = {}) {
  const now = new Date().toISOString();
  const created = { stations: 0, users: 0, generatedPassword: null };

  // Seed default station matching legacy station ID for smooth migration compatibility
  const existingStation = db.prepare('SELECT id FROM stations WHERE id = ?').get('STN_20261209_224824');
  if (!existingStation) {
    db.prepare(`
      INSERT INTO stations (id, code, name, city, supervisor_default, archive_threshold, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run('STN_20261209_224824', 'STXA_PANDESARA', 'STXA-PANDESARA', 'Surat', 'Adnan', 10000, now, now);
    created.stations++;
  }

  const adminUsername = options.adminUsername || process.env.BOOTSTRAP_ADMIN_USERNAME || 'masteradmin';
  const adminFullName = options.adminFullName || process.env.BOOTSTRAP_ADMIN_FULLNAME || 'Master Administrator';
  const uCheck = validateUsername(adminUsername);
  if (!uCheck.ok) throw new Error(uCheck.error);

  const existingAdmin = db.prepare('SELECT id FROM users WHERE username = ?').get(uCheck.value);
  if (!existingAdmin) {
    let password = options.adminPassword || process.env.BOOTSTRAP_ADMIN_PASSWORD || '';
    let mustChange = 0;
    if (!password) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error('BOOTSTRAP_ADMIN_PASSWORD environment variable is required in production.');
      }
      // Generate one-time CSPRNG password so no default password is ever hardcoded in source
      password = 'Ed!' + generateToken(12) + '9';
      mustChange = 1;
      created.generatedPassword = password;
    } else {
      const pCheck = validatePasswordPolicy(password);
      if (!pCheck.ok) throw new Error(pCheck.error);
    }

    const { hash, salt } = hashPassword(password);
    db.prepare(`
      INSERT INTO users (
        id, username, full_name, password_hash, password_salt, role,
        associate_id, supervisor_name, station_id, is_active,
        must_change_password, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'MasterAdmin', '', '', 'ALL', 1, ?, ?, ?)
    `).run(generateId('USR'), uCheck.value, adminFullName, hash, salt, mustChange, now, now);
    created.users++;
  }

  return created;
}

if (require.main === module) {
  const config = loadConfig();
  const db = openDatabase(config.dbPath);
  runMigrations(db);
  const res = seedDatabase(db);
  db.close();
  console.log(JSON.stringify({
    success: true,
    dbPath: config.dbPath,
    stationsCreated: res.stations,
    usersCreated: res.users,
    ...(res.generatedPassword
      ? {
          notice: 'One-time bootstrap MasterAdmin password generated (save securely; change after first login).',
          username: process.env.BOOTSTRAP_ADMIN_USERNAME || 'masteradmin',
          oneTimePassword: res.generatedPassword
        }
      : {})
  }, null, 2));
}

module.exports = { seedDatabase };
