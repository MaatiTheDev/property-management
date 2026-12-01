const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const {
  hashPassword, verifyPassword, tx,
  PROPERTY_TYPES, PROPERTY_STATUSES, CUSTOMER_TYPES, LEAD_SOURCES, LEAD_STATUSES, LEASE_STATUSES,
} = require('./db');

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
  properties: {
    table: 'properties',
    search: ['title', 'location', 'type'],
    filters: ['status', 'type'],
    fields: {
      title: { kind: 'text', required: true },
      type: { kind: 'enum', values: PROPERTY_TYPES, required: true },
      location: { kind: 'text', required: true },
      rent: { kind: 'number', required: true, min: 0 },
      deposit: { kind: 'number', min: 0 },
      bathrooms: { kind: 'int', min: 0 },
      size_sqft: { kind: 'number', min: 0 },
      status: { kind: 'enum', values: PROPERTY_STATUSES },
      description: { kind: 'text' },
    },
    select: `SELECT p.*, printf('P%03d', p.id) AS code FROM properties p`,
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
               p.location AS property_location, c.name AS customer_name, c.phone AS customer_phone
             FROM leases r
             JOIN properties p ON p.id = r.property_id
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

function crudRouter(db, key, { uploadDir }) {
  const def = RESOURCES[key];
  const r = express.Router();
  const getOne = (id) => db.prepare(`${def.select} WHERE ${def.alias}.id = ?`).get(id);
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
    const sql = `${def.select} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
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
    const cols = Object.keys(data);
    const id = tx(db, () => {
      const info = db
        .prepare(`INSERT INTO ${def.table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
        .run(...cols.map((c) => data[c]));
      if (key === 'leases') syncPropertyStatus(db, data.property_id);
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
    const cols = Object.keys(data);
    if (cols.length) {
      tx(db, () => {
        db.prepare(`UPDATE ${def.table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`)
          .run(...cols.map((c) => data[c]), existing.id);
        if (key === 'leases') {
          syncPropertyStatus(db, existing.property_id);
          if (data.property_id && data.property_id !== existing.property_id) syncPropertyStatus(db, data.property_id);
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
        throw new HttpError(409, 'This record has rental records linked to it. Delete those first.');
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
  fs.rm(path.join(uploadDir, name), { force: true }, () => {});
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

function createApp(db, { corsOrigins = ['http://localhost:5173'], uploadDir } = {}) {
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
  for (const key of Object.keys(RESOURCES)) app.use(`/api/${key}`, crudRouter(db, key, { uploadDir }));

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
      },
      by_type: db.prepare('SELECT type, COUNT(*) count FROM properties GROUP BY type').all()
        .sort((a, b) => PROPERTY_TYPES.indexOf(a.type) - PROPERTY_TYPES.indexOf(b.type)),
      by_status: db.prepare('SELECT status, COUNT(*) count FROM properties GROUP BY status').all(),
      recent_properties: db.prepare(`${RESOURCES.properties.select} ORDER BY p.id DESC LIMIT 5`).all(),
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
    const monthly = months.map((month) => ({
      month,
      rent: leases.filter((l) => leaseCoversMonth(l, month)).reduce((s, l) => s + l.monthly_rent, 0),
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
  app.get('/api/settings', (req, res) => res.json(settingsObj()));

  app.put('/api/settings', adminOnly, (req, res) => {
    const allowed = ['company_name', 'currency'];
    const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const k of allowed) {
      if (req.body?.[k] === undefined) continue;
      const v = String(req.body[k]).trim();
      if (k === 'currency' && !/^[A-Z]{3}$/.test(v)) throw new HttpError(400, 'currency must be a 3-letter code, e.g. KES or USD');
      if (k === 'company_name' && (!v || v.length > 100)) throw new HttpError(400, 'company_name must be 1-100 characters');
      up.run(k, v);
    }
    res.json(settingsObj());
  });

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));

  // ---------- Errors ----------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'File is too large (max 5 MB)' });
    if (/CHECK constraint/i.test(err.message || '')) return res.status(400).json({ error: 'Invalid data' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}

module.exports = { createApp, RESOURCES, syncPropertyStatus, detectImage, monthsBetween };
