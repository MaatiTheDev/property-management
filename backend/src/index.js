const { open } = require('./db');
const { createApp } = require('./app');
const { ensureAdmin, seedSampleData } = require('./seed');
const { startScheduler, smsConfig } = require('./billing');

const db = open();
const admin = ensureAdmin(db);
if (process.env.SEED !== 'false') seedSampleData(db);

const PORT = Number(process.env.PORT) || 4000;
// Comma-separated list of frontend origins allowed to call the API ("*" allows any).
const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',').map((s) => s.trim()).filter(Boolean);

createApp(db, { corsOrigins, uploadDir: process.env.UPLOAD_DIR }).listen(PORT, () => {
  console.log(`API running at http://localhost:${PORT}/api`);
  console.log(`Allowed frontend origins: ${corsOrigins.join(', ')}`);
  console.log(smsConfig()
    ? `SMS: sending via Africa's Talking (${process.env.AT_USERNAME})`
    : 'SMS: not configured - reminders are recorded in Messages but not sent (set AT_USERNAME and AT_API_KEY)');
  startScheduler(db);
  if (admin) {
    console.log(`First run - admin account created: ${admin.email} / ${admin.password}`);
    console.log('Change this password from Settings after logging in.');
  }
});
