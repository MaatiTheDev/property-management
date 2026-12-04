const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const {
  hashPassword, verifyPassword, tx,
  PROPERTY_TYPES, PROPERTY_STATUSES, CUSTOMER_TYPES, LEAD_SOURCES, LEAD_STATUSES, LEASE_STATUSES,
  INVOICE_KINDS, PAYMENT_METHODS,
} = require('./db');
const billing = require('./billing');

const SESSION_DAYS = 7;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Field definitions drive validation for each CRUD resource.
 * kind: text | email | number | int | enum | date | ref
 */
const RESOURCES = {
  buildings: {
    table: 'buildings',
    search: ['name', 'location'],
    filters: [],
    fields: {
      name: { kind: 'text', required: true },
      location: { kind: 'text', required: true },
      description: { kind: 'text' },
    },
    // Unit counts, occupancy, rent roll and overdue balance per building.
    select: (today) => `SELECT b.*, printf('B%03d', b.id) AS code,
        (SELECT COUNT(*) FROM properties p WHERE p.building_id = b.id) AS units,
        (SELECT COUNT(*) FROM properties p WHERE p.building_id = b.id AND p.status = 'Rented') AS occupied,
        (SELECT COUNT(*) FROM properties p WHERE p.building_id = b.id AND p.status = 'Available') AS vacant,
        (SELECT COALESCE(SUM(l.monthly_rent), 0) FROM leases l JOIN properties p ON p.id = l.property_id
           WHERE p.building_id = b.id AND l.status = 'Active') AS rent_roll,
        (SELECT COALESCE(SUM(inv.balance), 0) FROM (${billing.invoiceSelect(today)}) inv
           WHERE inv.building_id = b.id AND inv.status = 'Overdue') AS arrears
      FROM buildings b`,
    alias: 'b',
  },
  properties: {
    table: 'properties',
    search: ['title', 'location', 'type', 'unit_number', 'b.name'],
    filters: ['status', 'type', 'building_id'],
    fields: {
      building_id: { kind: 'ref', table: 'buildings' },
      unit_number: { kind: 'text' },
      title: { kind: 'text' },
      type: { kind: 'enum', values: PROPERTY_TYPES, required: true },
      location: { kind: 'text' }, // defaults to the building's location
      rent: { kind: 'number', required: true, min: 0 },
      deposit: { kind: 'number', min: 0 },
      bathrooms: { kind: 'int', min: 0 },
      size_sqft: { kind: 'number', min: 0 },
      status: { kind: 'enum', values: PROPERTY_STATUSES },
      description: { kind: 'text' },
    },
    select: `SELECT p.*, printf('P%03d', p.id) AS code, b.name AS building_name
             FROM properties p LEFT JOIN buildings b ON b.id = p.building_id`,
    alias: 'p',
  },
  customers: {
    table: 'customers',
    search: ['name', 'email', 'phone', 'id_number'],
    filters: ['type'],
    fields: {
      name: { kind: 'text', required: true },
      email: { kind: 'email' },
      phone: { kind: 'text' },
      type: { kind: 'enum', values: CUSTOMER_TYPES },
      id_number: { kind: 'text' },
      address: { kind: 'text' },
      notes: { kind: 'text' },
    },
    select: `SELECT c.*, printf('C%03d', c.id) AS code,
               (SELECT COUNT(*) FROM leases l WHERE l.customer_id = c.id AND l.status = 'Active') AS active_leases
             FROM customers c`,
    alias: 'c',
  },
  leads: {
    table: 'leads',
    search: ['name', 'email', 'phone'],
    filters: ['status', 'source'],
    fields: {
      name: { kind: 'text', required: true },
      email: { kind: 'email' },
      phone: { kind: 'text' },
      source: { kind: 'enum', values: LEAD_SOURCES },
      property_id: { kind: 'ref', table: 'properties' },
      status: { kind: 'enum', values: LEAD_STATUSES },
      notes: { kind: 'text' },
    },
    select: `SELECT l.*, printf('L%03d', l.id) AS code, p.title AS property_title
             FROM leads l LEFT JOIN properties p ON p.id = l.property_id`,
    alias: 'l',
  },
  leases: {
    table: 'leases',
    search: ['p.title', 'c.name'],
    filters: ['status'],
    fields: {
      property_id: { kind: 'ref', table: 'properties', required: true },
      customer_id: { kind: 'ref', table: 'customers', required: true },
      monthly_rent: { kind: 'number', required: true, min: 0 },
      deposit: { kind: 'number', min: 0 },
      start_date: { kind: 'date', required: true },
      end_date: { kind: 'date' },
      status: { kind: 'enum', values: LEASE_STATUSES },
      notes: { kind: 'text' },
    },
    select: `SELECT r.*, printf('R%03d', r.id) AS code, p.title AS property_title, p.type AS property_type,
               p.location AS property_location, p.unit_number, b.name AS building_name,
               c.name AS customer_name, c.phone AS customer_phone
             FROM leases r
             JOIN properties p ON p.id = r.property_id
             LEFT JOIN buildings b ON b.id = p.building_id
             JOIN customers c ON c.id = r.customer_id`,
    alias: 'r',
  },
};

// Prices are deliberately not exposed publicly; visitors enquire instead.
const PUBLIC_PROPERTY_COLUMNS = `id, printf('P%03d', id) AS code, title, type, location, status, photo`;

function validate(db, def, body, { partial = false } = {}) {
  const out = {};
  for (const [name, f] of Object.entries(def.fields)) {
    if (!(name in body)) {
      if (f.required && !partial) throw new HttpError(400, `${name} is required`);
      continue;
    }
    let v = body[name];
    if (v === '' || v === undefined) v = null;
    if (v === null) {
      if (f.required) throw new HttpError(400, `${name} is required`);
      out[name] = null;
      continue;
    }
    switch (f.kind) {
      case 'text':
        v = String(v).trim();
        if (f.required && !v) throw new HttpError(400, `${name} is required`);
        if (v.length > 5000) throw new HttpError(400, `${name} is too long`);
        break;
      case 'email':
        v = String(v).trim();
        if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new HttpError(400, `${name} must be a valid email`);
        break;
      case 'number':
      case 'int':
      case 'ref':
        v = Number(v);
        if (!Number.isFinite(v)) throw new HttpError(400, `${name} must be a number`);
        if ((f.kind === 'int' || f.kind === 'ref') && !Number.isInteger(v)) throw new HttpError(400, `${name} must be a whole number`);
        if (f.min !== undefined && v < f.min) throw new HttpError(400, `${name} must be at least ${f.min}`);
        if (f.kind === 'ref' && !db.prepare(`SELECT 1 FROM ${f.table} WHERE id = ?`).get(v)) {
          throw new HttpError(400, `${name} refers to a record that does not exist`);
        }
        break;
      case 'enum':
        if (!f.values.includes(v)) throw new HttpError(400, `${name} must be one of: ${f.values.join(', ')}`);
        break;
      case 'date':
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new HttpError(400, `${name} must be a date (YYYY-MM-DD)`);
        break;
    }
    out[name] = v;
  }
  return out;
}

/** Derive a property's status from its leases. Called whenever leases change. */
function syncPropertyStatus(db, propertyId) {
  const rows = db.prepare('SELECT status FROM leases WHERE property_id = ?').all(propertyId);
  let status = 'Available';
  if (rows.some((r) => r.status === 'Active')) status = 'Rented';
  else if (rows.some((r) => r.status === 'Pending')) status = 'Reserved';
  db.prepare('UPDATE properties SET status = ? WHERE id = ?').run(status, propertyId);
}

/** A property can have at most one Pending/Active lease at a time. */
function assertPropertyFree(db, propertyId, status, excludeLeaseId = 0) {
  if (!['Pending', 'Active'].includes(status)) return;
  const clash = db.prepare(`SELECT printf('R%03d', id) code, status FROM leases
    WHERE property_id = ? AND status IN ('Pending','Active') AND id != ?`).get(propertyId, excludeLeaseId);
  if (clash) throw new HttpError(409, `This property already has a ${clash.status.toLowerCase()} rental (${clash.code}). End or cancel it first.`);
}

/** Fill in a unit's title and location from its building when they are left blank. */
function applyUnitDefaults(db, data, existing = {}) {
  const merged = { ...existing, ...data };
  if (merged.building_id) {
    const b = db.prepare('SELECT name, location FROM buildings WHERE id = ?').get(merged.building_id);
    if (!merged.title && merged.unit_number) data.title = `${b.name} ${merged.unit_number}`;
    if (!merged.location) data.location = b.location;
  }
  if (!({ ...existing, ...data }).title) throw new HttpError(400, 'title is required (or choose a building and unit number)');
  if (!({ ...existing, ...data }).location) throw new HttpError(400, 'location is required');
}

function crudRouter(db, key, { uploadDir, clock }) {
  const def = RESOURCES[key];
  const r = express.Router();
  const selectSql = () => (typeof def.select === 'function' ? def.select(clock()) : def.select);
  const getOne = (id) => db.prepare(`${selectSql()} WHERE ${def.alias}.id = ?`).get(id);
  // Invoice a tenancy for the current month as soon as it becomes active (if automatic invoicing is on).
  const invoiceNow = (leaseId) => {
    const lease = db.prepare('SELECT status FROM leases WHERE id = ?').get(leaseId);
    const auto = db.prepare("SELECT value FROM settings WHERE key = 'auto_invoice'").get()?.value !== 'off';
    if (auto && lease?.status === 'Active') billing.generateRentInvoices(db, clock().slice(0, 7), { leaseId });
  };
  // When a tenancy ends (or is cancelled), drop unpaid rent invoices for months after the move-out.
  const removeUnearnedInvoices = (leaseId) => {
    const l = db.prepare('SELECT status, start_date, end_date FROM leases WHERE id = ?').get(leaseId);
    if (!l || !['Ended', 'Cancelled'].includes(l.status)) return;
    const after = l.status === 'Cancelled' ? '0000-00' : (l.end_date || '9999-12').slice(0, 7);
    db.prepare(`DELETE FROM invoices WHERE lease_id = ? AND kind = 'Rent' AND period > ?
      AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.invoice_id = invoices.id)`).run(leaseId, after);
  };
  const qualify = (col) => (col.includes('.') ? col : `${def.alias}.${col}`);

  r.get('/', (req, res) => {
    const where = [];
    const params = [];
    if (req.query.q) {
      where.push(`(${def.search.map((c) => `${qualify(c)} LIKE ?`).join(' OR ')})`);
      def.search.forEach(() => params.push(`%${req.query.q}%`));
    }
    for (const f of def.filters) {
      if (req.query[f]) {
        where.push(`${qualify(f)} = ?`);
        params.push(String(req.query[f]));
      }
    }
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 1), 1000);
    const sql = `${selectSql()} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                 ORDER BY ${def.alias}.id DESC LIMIT ${limit}`;
    res.json(db.prepare(sql).all(...params));
  });

  r.get('/:id', (req, res) => {
    const row = getOne(req.params.id);
    if (!row) throw new HttpError(404, 'Not found');
    res.json(row);
  });

  r.post('/', (req, res) => {
    const data = validate(db, def, req.body || {});
    if (key === 'leases') {
      data.status ??= 'Pending';
      if (data.end_date && data.end_date < data.start_date) throw new HttpError(400, 'end_date cannot be before start_date');
      assertPropertyFree(db, data.property_id, data.status);
    }
    if (key === 'properties') applyUnitDefaults(db, data);
    const cols = Object.keys(data);
    const id = tx(db, () => {
      const info = db
        .prepare(`INSERT INTO ${def.table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
        .run(...cols.map((c) => data[c]));
      if (key === 'leases') {
        syncPropertyStatus(db, data.property_id);
        invoiceNow(info.lastInsertRowid);
      }
      return info.lastInsertRowid;
    });
    res.status(201).json(getOne(id));
  });

  r.put('/:id', (req, res) => {
    const existing = db.prepare(`SELECT * FROM ${def.table} WHERE id = ?`).get(req.params.id);
    if (!existing) throw new HttpError(404, 'Not found');
    const data = validate(db, def, req.body || {}, { partial: true });
    if (key === 'leases') {
      const merged = { ...existing, ...data };
      if (merged.end_date && merged.end_date < merged.start_date) throw new HttpError(400, 'end_date cannot be before start_date');
      assertPropertyFree(db, merged.property_id, merged.status, existing.id);
    }
    if (key === 'properties') applyUnitDefaults(db, data, existing);
    const cols = Object.keys(data);
    if (cols.length) {
      tx(db, () => {
        db.prepare(`UPDATE ${def.table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`)
          .run(...cols.map((c) => data[c]), existing.id);
        if (key === 'leases') {
          syncPropertyStatus(db, existing.property_id);
          if (data.property_id && data.property_id !== existing.property_id) syncPropertyStatus(db, data.property_id);
          removeUnearnedInvoices(existing.id);
          invoiceNow(existing.id);
        }
      });
    }
    res.json(getOne(existing.id));
  });

  r.delete('/:id', (req, res) => {
    const existing = db.prepare(`SELECT * FROM ${def.table} WHERE id = ?`).get(req.params.id);
    if (!existing) throw new HttpError(404, 'Not found');
    try {
      tx(db, () => {
        db.prepare(`DELETE FROM ${def.table} WHERE id = ?`).run(existing.id);
        if (key === 'leases') syncPropertyStatus(db, existing.property_id);
      });
    } catch (e) {
      if (/FOREIGN KEY/i.test(e.message)) {
        throw new HttpError(409, {
          buildings: 'This building still has units. Delete or move them first.',
          leases: 'This rental has invoices. Delete its invoices first, or mark the rental as Ended instead.',
        }[key] || 'This record has rentals linked to it. Delete those first.');
      }
      throw e;
    }
    if (key === 'properties' && existing.photo) removePhoto(uploadDir, existing.photo);
    res.status(204).end();
  });

  return r;
}

/** Identify an image by its first bytes rather than trusting the client's Content-Type. */
function detectImage(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function removePhoto(uploadDir, name) {
  if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(name || '')) return;
  try { fs.rmSync(path.join(uploadDir, name), { force: true }); } catch (e) { console.error('Could not remove photo:', e.message); }
}

/** Simple fixed-window rate limiter keyed by IP: check() rejects when over the limit, hit() records an attempt. */
function rateLimiter({ max, windowMs, message }) {
  const hits = new Map();
  const current = (req) => {
    const now = Date.now();
    let rec = hits.get(req.ip);
    if (!rec || now > rec.reset) {
      rec = { count: 0, reset: now + windowMs };
      hits.set(req.ip, rec);
      if (hits.size > 10_000) for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
    }
    return rec;
  };
  return {
    check(req) { if (current(req).count >= max) throw new HttpError(429, message); },
    hit(req) { current(req).count++; },
  };
}

/** Month keys ("YYYY-MM") from `from` to `to`, capped to keep reports bounded. */
function monthsBetween(from, to, cap = 60) {
  const out = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const end = to.slice(0, 7);
  while (out.length < cap) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > end) break;
    out.push(key);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/** Whether a lease is in force at some point during the month "YYYY-MM". */
function leaseCoversMonth(lease, month) {
  const first = `${month}-01`;
  const last = `${month}-31`; // string comparison: any day in the month is <= "-31"
  return lease.start_date <= last && (!lease.end_date || lease.end_date >= first);
}

function createApp(db, { corsOrigins = ['http://localhost:5173'], uploadDir, clock = billing.todayStr, smsTransport } = {}) {
  uploadDir ??= path.join(__dirname, '..', 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  // CORS: the frontend is served from a different origin. Auth uses a bearer
  // token (not cookies), so credentials are not needed.
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && (corsOrigins.includes('*') || corsOrigins.includes(origin))) {
      res.set('Access-Control-Allow-Origin', corsOrigins.includes('*') ? '*' : origin);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.set('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    next();
  });

  // Property photos are public (shown on the landing page).
  app.use('/uploads', express.static(uploadDir, {
    maxAge: '7d',
    setHeaders: (res) => {
      res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; sandbox");
      res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    },
  }));

  // Photo upload needs the raw body, so it is registered before the JSON parser.
  // (Auth for it is checked inline below.)
  const rawImage = express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_PHOTO_BYTES });

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  // ---------- Public (landing page) ----------
  const settingsObj = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));

  app.get('/api/public/info', (req, res) => {
    const s = settingsObj();
    res.json({ company_name: s.company_name, currency: s.currency, property_types: PROPERTY_TYPES });
  });

  app.get('/api/public/properties', (req, res) => {
    const where = ["status = 'Available'"];
    const params = [];
    if (req.query.type && PROPERTY_TYPES.includes(req.query.type)) {
      where.push('type = ?');
      params.push(req.query.type);
    }
    res.json(db.prepare(`SELECT ${PUBLIC_PROPERTY_COLUMNS} FROM properties WHERE ${where.join(' AND ')}
      ORDER BY photo IS NULL, id DESC LIMIT 50`).all(...params));
  });

  const enquiryLimit = rateLimiter({ max: 5, windowMs: 60 * 60_000, message: 'Too many enquiries. Please try again later or call us.' });

  app.post('/api/public/enquiries', (req, res) => {
    enquiryLimit.check(req);
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const phone = String(b.phone || '').trim();
    const email = String(b.email || '').trim();
    const message = String(b.message || '').trim();
    if (!name || name.length > 100) throw new HttpError(400, 'Please enter your name');
    if (!phone && !email) throw new HttpError(400, 'Please enter a phone number or email so we can reach you');
    if (phone.length > 30) throw new HttpError(400, 'Phone number is too long');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Please enter a valid email');
    if (message.length > 2000) throw new HttpError(400, 'Message is too long');
    let propertyId = null;
    if (b.property_id) {
      const p = db.prepare('SELECT id FROM properties WHERE id = ?').get(Number(b.property_id));
      propertyId = p ? p.id : null;
    }
    enquiryLimit.hit(req);
    db.prepare("INSERT INTO leads (name, phone, email, source, property_id, status, notes) VALUES (?, ?, ?, 'Website', ?, 'New', ?)")
      .run(name, phone || null, email || null, propertyId, message || null);
    res.status(201).json({ ok: true });
  });

  // ---------- Auth ----------
  const loginLimit = rateLimiter({ max: 10, windowMs: 15 * 60_000, message: 'Too many login attempts. Try again later.' });

  app.post('/api/auth/login', (req, res) => {
    loginLimit.check(req);
    const { email, password } = req.body || {};
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || ''));
    if (!user || !verifyPassword(String(password || ''), user.password_hash)) {
      loginLimit.hit(req);
      throw new HttpError(401, 'Invalid email or password');
    }
    db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+${SESSION_DAYS} days'))`)
      .run(token, user.id);
    res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  });

  // Everything below requires a valid session
  app.use('/api', (req, res, next) => {
    const m = /^Bearer ([a-f0-9]{64})$/.exec(req.get('authorization') || '');
    const user = m && db.prepare(`
      SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token = ? AND s.expires_at > datetime('now')`).get(m[1]);
    if (!user) throw new HttpError(401, 'Please log in');
    req.user = user;
    req.token = m[1];
    next();
  });

  const adminOnly = (req, res, next) => {
    if (req.user.role !== 'admin') throw new HttpError(403, 'Admins only');
    next();
  };

  app.get('/api/auth/me', (req, res) => res.json(req.user));

  app.post('/api/auth/logout', (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
    res.status(204).end();
  });

  app.post('/api/auth/password', (req, res) => {
    const { current_password, new_password } = req.body || {};
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(String(current_password || ''), user.password_hash)) throw new HttpError(400, 'Current password is incorrect');
    if (String(new_password || '').length < 8) throw new HttpError(400, 'New password must be at least 8 characters');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(new_password), user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(user.id, req.token);
    res.status(204).end();
  });

  // ---------- Users (admin) ----------
  app.get('/api/users', adminOnly, (req, res) => {
    res.json(db.prepare('SELECT id, name, email, role, created_at FROM users ORDER BY id').all());
  });

  app.post('/api/users', adminOnly, (req, res) => {
    const { name, email, password, role = 'agent' } = req.body || {};
    if (!String(name || '').trim()) throw new HttpError(400, 'name is required');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ''))) throw new HttpError(400, 'A valid email is required');
    if (String(password || '').length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
    if (!['admin', 'agent'].includes(role)) throw new HttpError(400, 'role must be admin or agent');
    try {
      const info = db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
        .run(String(name).trim(), String(email).trim(), hashPassword(password), role);
      res.status(201).json(db.prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?').get(info.lastInsertRowid));
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw new HttpError(409, 'A user with that email already exists');
      throw e;
    }
  });

  app.delete('/api/users/:id', adminOnly, (req, res) => {
    if (Number(req.params.id) === req.user.id) throw new HttpError(400, 'You cannot delete your own account');
    db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
    res.status(204).end();
  });

  // ---------- Property photos ----------
  app.post('/api/properties/:id/photo', rawImage, (req, res) => {
    const prop = db.prepare('SELECT id, photo FROM properties WHERE id = ?').get(req.params.id);
    if (!prop) throw new HttpError(404, 'Not found');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Send a JPEG, PNG or WebP image');
    const ext = detectImage(req.body);
    if (!ext) throw new HttpError(400, 'The file is not a valid JPEG, PNG or WebP image');
    const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(uploadDir, name), req.body);
    db.prepare('UPDATE properties SET photo = ? WHERE id = ?').run(name, prop.id);
    if (prop.photo) removePhoto(uploadDir, prop.photo);
    res.json(db.prepare(`${RESOURCES.properties.select} WHERE p.id = ?`).get(prop.id));
  });

  app.delete('/api/properties/:id/photo', (req, res) => {
    const prop = db.prepare('SELECT id, photo FROM properties WHERE id = ?').get(req.params.id);
    if (!prop) throw new HttpError(404, 'Not found');
    db.prepare('UPDATE properties SET photo = NULL WHERE id = ?').run(prop.id);
    if (prop.photo) removePhoto(uploadDir, prop.photo);
    res.status(204).end();
  });

  // ---------- Resources ----------
  // Bulk-create units in a building, e.g. A1..A20 (registered before the generic routes).
  app.post('/api/buildings/:id/units', (req, res) => {
    const b = db.prepare('SELECT * FROM buildings WHERE id = ?').get(req.params.id);
    if (!b) throw new HttpError(404, 'Not found');
    const body = req.body || {};
    const prefix = String(body.prefix ?? '').trim();
    const start = Number(body.start ?? 1);
    const count = Number(body.count);
    if (prefix.length > 10 || !/^[\w-]*$/.test(prefix)) throw new HttpError(400, 'prefix must be up to 10 letters, numbers or dashes');
    if (!Number.isInteger(start) || start < 0) throw new HttpError(400, 'start must be a whole number');
    if (!Number.isInteger(count) || count < 1 || count > 200) throw new HttpError(400, 'count must be between 1 and 200');
    const unit = validate(db, {
      fields: {
        type: RESOURCES.properties.fields.type, rent: RESOURCES.properties.fields.rent,
        deposit: RESOURCES.properties.fields.deposit, bathrooms: RESOURCES.properties.fields.bathrooms,
        size_sqft: RESOURCES.properties.fields.size_sqft, description: RESOURCES.properties.fields.description,
      },
    }, body);
    const exists = db.prepare('SELECT 1 FROM properties WHERE building_id = ? AND unit_number = ? COLLATE NOCASE');
    const ins = db.prepare(`INSERT INTO properties (building_id, unit_number, title, type, location, rent, deposit, bathrooms, size_sqft, description)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const created = [];
    const skipped = [];
    tx(db, () => {
      for (let n = start; n < start + count; n++) {
        const no = `${prefix}${n}`;
        if (exists.get(b.id, no)) { skipped.push(no); continue; }
        ins.run(b.id, no, `${b.name} ${no}`, unit.type, b.location, unit.rent, unit.deposit ?? null,
          unit.bathrooms ?? null, unit.size_sqft ?? null, unit.description ?? null);
        created.push(no);
      }
    });
    res.status(201).json({ created, skipped });
  });

  for (const key of Object.keys(RESOURCES)) app.use(`/api/${key}`, crudRouter(db, key, { uploadDir, clock }));

  // ---------- Invoices & payments ----------
  const invoiceById = (id) => db.prepare(`${billing.invoiceSelect(clock())} WHERE inv.id = ?`).get(id);

  app.get('/api/invoices', (req, res) => {
    const where = [];
    const params = [];
    if (req.query.q) {
      where.push('(customer_name LIKE ? OR property_title LIKE ? OR building_name LIKE ? OR code LIKE ?)');
      params.push(...Array(4).fill(`%${req.query.q}%`));
    }
    for (const f of ['status', 'kind', 'period', 'building_id', 'customer_id', 'lease_id']) {
      if (req.query[f]) { where.push(`${f} = ?`); params.push(String(req.query[f])); }
    }
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 1), 1000);
    res.json(db.prepare(`${billing.invoiceSelect(clock())} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY due_date DESC, id DESC LIMIT ${limit}`).all(...params));
  });

  app.get('/api/invoices/:id', (req, res) => {
    const inv = invoiceById(req.params.id);
    if (!inv) throw new HttpError(404, 'Not found');
    inv.payments = db.prepare(`SELECT pay.*, u.name AS recorded_by_name FROM payments pay
      LEFT JOIN users u ON u.id = pay.recorded_by WHERE pay.invoice_id = ? ORDER BY pay.paid_on, pay.id`).all(inv.id);
    res.json(inv);
  });

  const invoiceFields = {
    lease_id: { kind: 'ref', table: 'leases', required: true },
    kind: { kind: 'enum', values: INVOICE_KINDS, required: true },
    period: { kind: 'text', required: true },
    description: { kind: 'text' },
    amount: { kind: 'number', required: true, min: 0 },
    due_date: { kind: 'date', required: true },
    notes: { kind: 'text' },
  };
  const checkPeriod = (p) => {
    if (p !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(p)) throw new HttpError(400, 'period must be a month (YYYY-MM)');
  };

  app.post('/api/invoices', (req, res) => {
    const data = validate(db, { fields: invoiceFields }, req.body || {});
    checkPeriod(data.period);
    const cols = Object.keys(data);
    const info = db.prepare(`INSERT INTO invoices (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
      .run(...cols.map((c) => data[c]));
    res.status(201).json(invoiceById(info.lastInsertRowid));
  });

  app.put('/api/invoices/:id', (req, res) => {
    const inv = invoiceById(req.params.id);
    if (!inv) throw new HttpError(404, 'Not found');
    const { lease_id, ...editable } = invoiceFields; // the tenancy of an invoice cannot be changed
    const data = validate(db, { fields: editable }, req.body || {}, { partial: true });
    checkPeriod(data.period);
    if (data.amount !== undefined && data.amount < inv.paid - 0.005) {
      throw new HttpError(400, `Amount cannot be less than what has already been paid (${inv.paid})`);
    }
    const cols = Object.keys(data);
    if (cols.length) db.prepare(`UPDATE invoices SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => data[c]), inv.id);
    res.json(invoiceById(inv.id));
  });

  app.delete('/api/invoices/:id', (req, res) => {
    const inv = invoiceById(req.params.id);
    if (!inv) throw new HttpError(404, 'Not found');
    if (inv.paid > 0) throw new HttpError(409, 'This invoice has payments. Delete the payments first.');
    db.prepare('DELETE FROM invoices WHERE id = ?').run(inv.id);
    res.status(204).end();
  });

  app.post('/api/invoices/generate', (req, res) => {
    const period = String(req.body?.period || clock().slice(0, 7));
    checkPeriod(period);
    res.json(tx(db, () => billing.generateRentInvoices(db, period)));
  });

  app.post('/api/invoices/:id/payments', (req, res) => {
    const inv = invoiceById(req.params.id);
    if (!inv) throw new HttpError(404, 'Not found');
    const data = validate(db, {
      fields: {
        amount: { kind: 'number', required: true, min: 0.01 },
        paid_on: { kind: 'date', required: true },
        method: { kind: 'enum', values: PAYMENT_METHODS, required: true },
        reference: { kind: 'text' },
        notes: { kind: 'text' },
      },
    }, req.body || {});
    if (data.amount > inv.balance + 0.005) {
      throw new HttpError(400, `Amount is more than the balance due (${inv.balance}). Record the extra on the next invoice instead.`);
    }
    if (data.reference && data.method === 'M-Pesa') data.reference = data.reference.toUpperCase();
    if (data.reference && db.prepare('SELECT 1 FROM payments WHERE reference = ? AND method = ?').get(data.reference, data.method)) {
      throw new HttpError(409, `A ${data.method} payment with reference ${data.reference} has already been recorded`);
    }
    db.prepare('INSERT INTO payments (invoice_id, amount, paid_on, method, reference, notes, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(inv.id, data.amount, data.paid_on, data.method, data.reference ?? null, data.notes ?? null, req.user.id);
    res.status(201).json(invoiceById(inv.id));
  });

  app.delete('/api/payments/:id', adminOnly, (req, res) => {
    const info = db.prepare('DELETE FROM payments WHERE id = ?').run(req.params.id);
    if (!info.changes) throw new HttpError(404, 'Not found');
    res.status(204).end();
  });

  // ---------- Arrears & SMS ----------
  app.get('/api/arrears', (req, res) => res.json(billing.arrears(db, clock())));

  const smsLimit = rateLimiter({ max: 300, windowMs: 60 * 60_000, message: 'Too many SMS sent in the last hour. Try again later.' });
  const send = async (req, msg) => {
    smsLimit.check(req);
    smsLimit.hit(req);
    return billing.sendSms(db, msg, smsTransport);
  };

  app.post('/api/invoices/:id/remind', async (req, res) => {
    const inv = invoiceById(req.params.id);
    if (!inv) throw new HttpError(404, 'Not found');
    if (inv.balance <= 0) throw new HttpError(400, 'This invoice is already paid');
    res.json(await send(req, { customerId: inv.customer_id, invoiceId: inv.id, kind: 'invoice',
      to: inv.customer_phone, message: billing.invoiceMessage(db, inv, clock()) }));
  });

  app.post('/api/arrears/:customerId/remind', async (req, res) => {
    const t = billing.arrears(db, clock()).tenants.find((x) => x.customer_id === Number(req.params.customerId));
    if (!t) throw new HttpError(400, 'This tenant has no overdue balance');
    res.json(await send(req, { customerId: t.customer_id, kind: 'arrears', to: t.customer_phone,
      message: billing.arrearsMessage(db, t.customer_name, t.total) }));
  });

  app.post('/api/arrears/remind-all', async (req, res) => {
    const out = { Sent: 0, Logged: 0, Failed: 0 };
    for (const t of billing.arrears(db, clock()).tenants) {
      const r = await send(req, { customerId: t.customer_id, kind: 'arrears', to: t.customer_phone,
        message: billing.arrearsMessage(db, t.customer_name, t.total) });
      out[r.status]++;
    }
    res.json(out);
  });

  app.get('/api/messages', (req, res) => {
    const where = [];
    const params = [];
    if (req.query.q) { where.push('(m.to_phone LIKE ? OR m.message LIKE ? OR c.name LIKE ?)'); params.push(...Array(3).fill(`%${req.query.q}%`)); }
    if (req.query.status) { where.push('m.status = ?'); params.push(String(req.query.status)); }
    res.json(db.prepare(`SELECT m.*, c.name AS customer_name FROM sms_messages m LEFT JOIN customers c ON c.id = m.customer_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY m.id DESC LIMIT 500`).all(...params));
  });

  app.post('/api/leads/:id/convert', (req, res) => {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
    if (!lead) throw new HttpError(404, 'Not found');
    if (lead.status === 'Converted') throw new HttpError(400, 'Lead is already converted');
    const type = CUSTOMER_TYPES.includes(req.body?.type) ? req.body.type : 'Tenant';
    const id = tx(db, () => {
      const info = db.prepare('INSERT INTO customers (name, email, phone, type, notes) VALUES (?, ?, ?, ?, ?)')
        .run(lead.name, lead.email, lead.phone, type, `Converted from lead L${String(lead.id).padStart(3, '0')}. ${lead.notes || ''}`.trim());
      db.prepare("UPDATE leads SET status = 'Converted' WHERE id = ?").run(lead.id);
      return info.lastInsertRowid;
    });
    res.status(201).json(db.prepare(`${RESOURCES.customers.select} WHERE c.id = ?`).get(id));
  });

  // ---------- Dashboard ----------
  app.get('/api/dashboard', (req, res) => {
    const one = (sql) => db.prepare(sql).get();
    const total = one('SELECT COUNT(*) n FROM properties').n;
    const rented = one("SELECT COUNT(*) n FROM properties WHERE status = 'Rented'").n;
    res.json({
      totals: {
        properties: total,
        rented,
        occupancy: total ? Math.round((rented / total) * 100) : 0,
        tenants: one("SELECT COUNT(DISTINCT customer_id) n FROM leases WHERE status = 'Active'").n,
        monthly_income: one("SELECT COALESCE(SUM(monthly_rent),0) n FROM leases WHERE status = 'Active'").n,
        open_leads: one("SELECT COUNT(*) n FROM leads WHERE status NOT IN ('Converted','Lost')").n,
        ...(() => {
          const today = clock();
          const month = today.slice(0, 7);
          const inv = billing.invoiceSelect(today);
          return {
            invoiced_this_month: db.prepare(`SELECT COALESCE(SUM(amount),0) n FROM (${inv}) x WHERE period = ?`).get(month).n,
            collected_this_month: db.prepare('SELECT COALESCE(SUM(amount),0) n FROM payments WHERE substr(paid_on,1,7) = ?').get(month).n,
            arrears: db.prepare(`SELECT COALESCE(SUM(balance),0) n FROM (${inv}) x WHERE status = 'Overdue'`).get().n,
            tenants_in_arrears: db.prepare(`SELECT COUNT(DISTINCT customer_id) n FROM (${inv}) x WHERE status = 'Overdue'`).get().n,
          };
        })(),
      },
      by_type: db.prepare('SELECT type, COUNT(*) count FROM properties GROUP BY type').all()
        .sort((a, b) => PROPERTY_TYPES.indexOf(a.type) - PROPERTY_TYPES.indexOf(b.type)),
      by_status: db.prepare('SELECT status, COUNT(*) count FROM properties GROUP BY status').all(),
      recent_properties: db.prepare(`${RESOURCES.properties.select} ORDER BY p.id DESC LIMIT 5`).all(),
      top_arrears: billing.arrears(db, clock()).tenants.slice(0, 5),
    });
  });

  // ---------- Reports ----------
  app.get('/api/reports', (req, res) => {
    const year = new Date().getFullYear();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : `${year}-01-01`;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') && req.query.to >= from ? req.query.to : `${year}-12-31`;
    const months = monthsBetween(from, to);

    // Expected rent: a lease counts for every month it is in force (Active, or Ended in the past).
    const leases = db.prepare(`SELECT r.monthly_rent, r.start_date, r.end_date, p.type FROM leases r
      JOIN properties p ON p.id = r.property_id WHERE r.status IN ('Active','Ended')`).all();
    const invoicedBy = Object.fromEntries(db.prepare(`SELECT period, SUM(amount) t FROM invoices
      WHERE period BETWEEN ? AND ? GROUP BY period`).all(months[0] || '', months.at(-1) || '').map((r) => [r.period, r.t]));
    const collectedBy = Object.fromEntries(db.prepare(`SELECT substr(paid_on,1,7) m, SUM(amount) t FROM payments
      WHERE paid_on BETWEEN ? AND ? GROUP BY m`).all(`${months[0] || ''}-01`, `${months.at(-1) || ''}-31`).map((r) => [r.m, r.t]));
    const monthly = months.map((month) => ({
      month,
      rent: leases.filter((l) => leaseCoversMonth(l, month)).reduce((s, l) => s + l.monthly_rent, 0),
      invoiced: invoicedBy[month] || 0,
      collected: collectedBy[month] || 0,
    }));
    const byType = new Map();
    for (const l of leases) {
      const n = months.filter((m) => leaseCoversMonth(l, m)).length;
      if (!n) continue;
      const t = byType.get(l.type) || { type: l.type, leases: 0, total: 0 };
      t.leases++;
      t.total += n * l.monthly_rent;
      byType.set(l.type, t);
    }

    res.json({
      from, to, months_capped: months.length === 60,
      total_rent: monthly.reduce((s, m) => s + m.rent, 0),
      total_invoiced: monthly.reduce((s, m) => s + m.invoiced, 0),
      total_collected: monthly.reduce((s, m) => s + m.collected, 0),
      monthly,
      by_property_type: [...byType.values()].sort((a, b) => b.total - a.total),
      occupancy_by_type: db.prepare(`SELECT type, COUNT(*) total, SUM(status = 'Rented') rented
        FROM properties GROUP BY type`).all().sort((a, b) => PROPERTY_TYPES.indexOf(a.type) - PROPERTY_TYPES.indexOf(b.type)),
      leases_started: db.prepare("SELECT COUNT(*) n FROM leases WHERE status IN ('Active','Ended') AND start_date BETWEEN ? AND ?").get(from, to).n,
      lead_funnel: db.prepare('SELECT status, COUNT(*) count FROM leads GROUP BY status').all(),
      lead_sources: db.prepare('SELECT source, COUNT(*) count FROM leads GROUP BY source ORDER BY count DESC').all(),
    });
  });

  // ---------- Settings ----------
  const settingsResponse = () => ({ ...settingsObj(), sms_configured: !!billing.smsConfig() });
  app.get('/api/settings', (req, res) => res.json(settingsResponse()));

  app.put('/api/settings', adminOnly, (req, res) => {
    const allowed = ['company_name', 'currency', 'rent_due_day', 'auto_invoice', 'auto_reminders', 'reminder_days_before'];
    const intIn = (v, lo, hi) => /^\d+$/.test(v) && Number(v) >= lo && Number(v) <= hi;
    const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const k of allowed) {
      if (req.body?.[k] === undefined) continue;
      const v = String(req.body[k]).trim();
      if (k === 'currency' && !/^[A-Z]{3}$/.test(v)) throw new HttpError(400, 'currency must be a 3-letter code, e.g. KES or USD');
      if (k === 'company_name' && (!v || v.length > 100)) throw new HttpError(400, 'company_name must be 1-100 characters');
      if (k === 'rent_due_day' && !intIn(v, 1, 28)) throw new HttpError(400, 'rent_due_day must be between 1 and 28');
      if (k === 'reminder_days_before' && !intIn(v, 0, 14)) throw new HttpError(400, 'reminder_days_before must be between 0 and 14');
      if ((k === 'auto_invoice' || k === 'auto_reminders') && !['on', 'off'].includes(v)) throw new HttpError(400, `${k} must be on or off`);
      up.run(k, v);
    }
    res.json(settingsResponse());
  });

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));

  // ---------- Errors ----------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'File is too large (max 5 MB)' });
    if (/CHECK constraint/i.test(err.message || '')) return res.status(400).json({ error: 'Invalid data' });
    if (/UNIQUE constraint failed: buildings/i.test(err.message || '')) return res.status(409).json({ error: 'A building with that name already exists' });
    if (/UNIQUE constraint failed: properties/i.test(err.message || '')) return res.status(409).json({ error: 'That unit number already exists in this building' });
    if (/UNIQUE constraint failed: invoices/i.test(err.message || '')) return res.status(409).json({ error: 'This tenancy already has a rent invoice for that month' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}

module.exports = { createApp, RESOURCES, syncPropertyStatus, detectImage, monthsBetween };
