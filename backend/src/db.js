const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'property.db');
const SCHEMA_VERSION = 4;

const PROPERTY_TYPES = ['Bedsitter', 'One Bedroom', 'Two Bedroom', 'Three Bedroom', 'Shop', 'Office', 'Mansion'];
const PROPERTY_STATUSES = ['Available', 'Reserved', 'Rented'];
const CUSTOMER_TYPES = ['Tenant', 'Prospect', 'Landlord'];
const LEAD_SOURCES = ['Website', 'Referral', 'Walk-in', 'Social Media', 'Phone', 'Other'];
const LEAD_STATUSES = ['New', 'Contacted', 'Qualified', 'Converted', 'Lost'];
const LEASE_STATUSES = ['Pending', 'Active', 'Ended', 'Cancelled'];
const INVOICE_KINDS = ['Rent', 'Water', 'Electricity', 'Service Charge', 'Repair', 'Other'];
const PAYMENT_METHODS = ['M-Pesa', 'Cash', 'Bank', 'Cheque', 'Other'];
const MAINTENANCE_CATEGORIES = ['Water', 'Electricity', 'Plumbing', 'Other'];
const MAINTENANCE_PRIORITIES = ['Low', 'Normal', 'Urgent'];
const MAINTENANCE_STATUSES = ['Open', 'In Progress', 'Resolved', 'Cancelled'];

const list = (arr) => arr.map((v) => `'${v}'`).join(',');

function open(file = DB_PATH) {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    backupOldSchema(file);
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  migrate(db);
  return db;
}

/**
 * Version 1 of the schema (sales + rentals, old property types) is not compatible.
 * Rather than guess how to convert it, move the old database aside and start fresh.
 */
function backupOldSchema(file) {
  if (!fs.existsSync(file)) return;
  const db = new DatabaseSync(file);
  const version = db.prepare('PRAGMA user_version').get().user_version;
  const hasTables = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='properties'").get();
  db.close();
  if (version >= 2 || !hasTables) return; // v2+ is upgraded in place by migrate()
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(file + suffix)) fs.renameSync(file + suffix, `${file}.v${version || 1}-backup-${stamp}${suffix}`);
  }
  console.log(`Old database (schema v${version || 1}) moved to ${file}.v${version || 1}-backup-${stamp}`);
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin','agent')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS buildings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      location TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS properties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      building_id INTEGER REFERENCES buildings(id) ON DELETE RESTRICT,
      unit_number TEXT,
      title TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN (${list(PROPERTY_TYPES)})),
      location TEXT NOT NULL,
      rent REAL NOT NULL CHECK (rent >= 0),
      deposit REAL CHECK (deposit >= 0),
      bathrooms INTEGER,
      size_sqft REAL,
      status TEXT NOT NULL DEFAULT 'Available' CHECK (status IN (${list(PROPERTY_STATUSES)})),
      description TEXT,
      photo TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      type TEXT NOT NULL DEFAULT 'Tenant' CHECK (type IN (${list(CUSTOMER_TYPES)})),
      id_number TEXT,
      address TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      source TEXT NOT NULL DEFAULT 'Website' CHECK (source IN (${list(LEAD_SOURCES)})),
      property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'New' CHECK (status IN (${list(LEAD_STATUSES)})),
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS leases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
      monthly_rent REAL NOT NULL CHECK (monthly_rent >= 0),
      deposit REAL CHECK (deposit >= 0),
      start_date TEXT NOT NULL DEFAULT (date('now')),
      end_date TEXT,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN (${list(LEASE_STATUSES)})),
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (end_date IS NULL OR end_date >= start_date)
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE RESTRICT,
      kind TEXT NOT NULL DEFAULT 'Rent' CHECK (kind IN (${list(INVOICE_KINDS)})),
      period TEXT NOT NULL CHECK (period GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
      description TEXT,
      amount REAL NOT NULL CHECK (amount >= 0),
      due_date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
      amount REAL NOT NULL CHECK (amount > 0),
      paid_on TEXT NOT NULL,
      method TEXT NOT NULL CHECK (method IN (${list(PAYMENT_METHODS)})),
      reference TEXT,
      notes TEXT,
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sms_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
      kind TEXT NOT NULL,
      to_phone TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Sent','Failed','Logged')),
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Tenant portal logins. Kept apart from staff users so a tenant token can never reach staff APIs.
    CREATE TABLE IF NOT EXISTS tenant_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL UNIQUE REFERENCES customers(id) ON DELETE CASCADE,
      login TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      must_change_password INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tenant_sessions (
      token TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES tenant_accounts(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS maintenance_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
      lease_id INTEGER REFERENCES leases(id) ON DELETE SET NULL,
      category TEXT NOT NULL CHECK (category IN (${list(MAINTENANCE_CATEGORIES)})),
      other_category TEXT,
      title TEXT NOT NULL,
      description TEXT,
      priority TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN (${list(MAINTENANCE_PRIORITIES)})),
      status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN (${list(MAINTENANCE_STATUSES)})),
      assigned_to TEXT,
      cost REAL CHECK (cost >= 0),
      invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
      reported_by TEXT NOT NULL DEFAULT 'staff' CHECK (reported_by IN ('tenant','staff')),
      resolved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (category != 'Other' OR (other_category IS NOT NULL AND trim(other_category) != ''))
    );

    -- Timeline of comments and status changes on a maintenance request.
    CREATE TABLE IF NOT EXISTS maintenance_updates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES maintenance_requests(id) ON DELETE CASCADE,
      author_type TEXT NOT NULL CHECK (author_type IN ('tenant','staff','system')),
      author_name TEXT,
      message TEXT,
      status TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_leases_property ON leases(property_id);
    CREATE INDEX IF NOT EXISTS idx_leases_customer ON leases(customer_id);
    CREATE INDEX IF NOT EXISTS idx_leads_property ON leads(property_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_lease ON invoices(lease_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_due ON invoices(due_date);
    CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);
    CREATE INDEX IF NOT EXISTS idx_sms_invoice ON sms_messages(invoice_id, kind);
    CREATE INDEX IF NOT EXISTS idx_maint_customer ON maintenance_requests(customer_id);
    CREATE INDEX IF NOT EXISTS idx_maint_property ON maintenance_requests(property_id);
    CREATE INDEX IF NOT EXISTS idx_maint_status ON maintenance_requests(status);
    CREATE INDEX IF NOT EXISTS idx_maint_updates ON maintenance_updates(request_id);
    -- one rent invoice per tenancy per month; other charges are unlimited
    CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_rent_period ON invoices(lease_id, period) WHERE kind = 'Rent';
  `);

  // v2 -> v3: properties gain a building and unit number.
  const cols = db.prepare('PRAGMA table_info(properties)').all().map((c) => c.name);
  if (!cols.includes('building_id')) db.exec('ALTER TABLE properties ADD COLUMN building_id INTEGER REFERENCES buildings(id) ON DELETE RESTRICT');
  if (!cols.includes('unit_number')) db.exec('ALTER TABLE properties ADD COLUMN unit_number TEXT');
  db.exec(`CREATE INDEX IF NOT EXISTS idx_properties_building ON properties(building_id);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_properties_unit ON properties(building_id, unit_number COLLATE NOCASE)
      WHERE building_id IS NOT NULL AND unit_number IS NOT NULL;`);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);

  const defaults = {
    company_name: 'Real Estate Management System',
    currency: 'KES',
    rent_due_day: '5', // rent is due on this day of each month
    auto_invoice: 'on', // create each month's rent invoices automatically
    auto_reminders: 'off', // send SMS reminders automatically
    reminder_days_before: '3',
  };
  const ins = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(defaults)) ins.run(k, v);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected);
}

/** Wrap a function in a transaction. */
function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = {
  open, hashPassword, verifyPassword, tx, DB_PATH,
  PROPERTY_TYPES, PROPERTY_STATUSES, CUSTOMER_TYPES, LEAD_SOURCES, LEAD_STATUSES, LEASE_STATUSES,
  INVOICE_KINDS, PAYMENT_METHODS, MAINTENANCE_CATEGORIES, MAINTENANCE_PRIORITIES, MAINTENANCE_STATUSES,
};
