const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'property.db');
const SCHEMA_VERSION = 2;

const PROPERTY_TYPES = ['Bedsitter', 'One Bedroom', 'Two Bedroom', 'Three Bedroom', 'Shop', 'Office', 'Mansion'];
const PROPERTY_STATUSES = ['Available', 'Reserved', 'Rented'];
const CUSTOMER_TYPES = ['Tenant', 'Prospect', 'Landlord'];
const LEAD_SOURCES = ['Website', 'Referral', 'Walk-in', 'Social Media', 'Phone', 'Other'];
const LEAD_STATUSES = ['New', 'Contacted', 'Qualified', 'Converted', 'Lost'];
const LEASE_STATUSES = ['Pending', 'Active', 'Ended', 'Cancelled'];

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
  if (version >= SCHEMA_VERSION || !hasTables) return;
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

    CREATE TABLE IF NOT EXISTS properties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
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

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_leases_property ON leases(property_id);
    CREATE INDEX IF NOT EXISTS idx_leases_customer ON leases(customer_id);
    CREATE INDEX IF NOT EXISTS idx_leads_property ON leads(property_id);
  `);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);

  const defaults = { company_name: 'Real Estate Management System', currency: 'KES' };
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
};
