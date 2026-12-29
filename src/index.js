'use strict';
const { createApp } = require('./server');
const { seedDatabase } = require('./db/seed');

const app = createApp();

// Ensure default station exists on fresh DB (never creates hardcoded credentials)
const stationCount = app.db.prepare('SELECT COUNT(*) AS cnt FROM stations').get().cnt;
const userCount = app.db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
if (stationCount === 0 || userCount === 0) {
  const seedRes = seedDatabase(app.db);
  if (seedRes.generatedPassword) {
    app.logger.warn('Bootstrap MasterAdmin created with one-time generated password', {
      username: process.env.BOOTSTRAP_ADMIN_USERNAME || 'masteradmin',
      note: 'Set BOOTSTRAP_ADMIN_PASSWORD env var or run npm run db:seed explicitly for controlled bootstrap.'
    });
    // Print one-time password strictly to stdout for initial local setup (never logged to JSON log sinks in prod)
    if (!app.config.isProd) {
      process.stdout.write(`\n[INITIAL SETUP] MasterAdmin username: ${process.env.BOOTSTRAP_ADMIN_USERNAME || 'masteradmin'}\n`);
      process.stdout.write(`[INITIAL SETUP] One-time password:    ${seedRes.generatedPassword}\n\n`);
    }
  }
}

app.server.listen(app.config.port, app.config.host, () => {
  app.logger.info('eDelivery BTS Pro server started', {
    url: `http://${app.config.host}:${app.config.port}`,
    env: app.config.nodeEnv,
    dbPath: app.config.dbPath
  });
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.logger.info('Shutting down gracefully', { signal });
  await app.close();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
