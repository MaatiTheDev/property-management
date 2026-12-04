/**
 * Tenant portal: tenants sign in to see their own rentals, invoices and payments,
 * and to report and follow maintenance requests.
 *
 * Tenant accounts and sessions live in their own tables, so a tenant token is never
 * accepted by the staff API (and vice versa). Every query here is scoped to the
 * signed-in tenant's customer_id.
 */
const crypto = require('node:crypto');
const express = require('express');
const { HttpError, rateLimiter } = require('./http');
const { hashPassword, verifyPassword, tx } = require('./db');
const billing = require('./billing');
const maintenance = require('./maintenance');

const SESSION_DAYS = 30;
// No look-alike characters (0/O, 1/l/I) so passwords read out or sent by SMS are easy to type.
const PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function tempPassword(length = 8) {
  let out = '';
  for (let i = 0; i < length; i++) out += PASSWORD_ALPHABET[crypto.randomInt(PASSWORD_ALPHABET.length)];
  return out;
}

/** A tenant signs in with their phone number (any common Kenyan format) or email. */
function normalizeLogin(raw) {
  const s = String(raw || '').trim();
  if (s.includes('@')) return s.toLowerCase();
  return billing.normalizePhone(s);
}

function portalUrl() {
  return `${(process.env.PUBLIC_URL || 'http://localhost:5173').replace(/\/$/, '')}/tenant`;
}

const unit = (r) => billing.unitLabel(r);

/** Public + tenant-authenticated routes, mounted at /api/tenant (before staff auth). */
function tenantRouter(db, { clock }) {
  const r = express.Router();
  const loginLimit = rateLimiter({ max: 10, windowMs: 15 * 60_000, message: 'Too many login attempts. Try again in a few minutes.' });
  const reportLimit = rateLimiter({ max: 30, windowMs: 24 * 60 * 60_000, message: 'Too many requests today. Please call the office.' });

  r.post('/login', (req, res) => {
    loginLimit.check(req);
    const login = normalizeLogin(req.body?.login);
    const account = login && db.prepare(`SELECT a.*, c.name FROM tenant_accounts a JOIN customers c ON c.id = a.customer_id
      WHERE a.login = ? AND a.active = 1`).get(login);
    if (!account || !verifyPassword(String(req.body?.password || ''), account.password_hash)) {
      loginLimit.hit(req);
      throw new HttpError(401, 'Wrong phone number/email or password');
    }
    db.prepare("DELETE FROM tenant_sessions WHERE expires_at < datetime('now')").run();
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare(`INSERT INTO tenant_sessions (token, account_id, expires_at) VALUES (?, ?, datetime('now', '+${SESSION_DAYS} days'))`).run(token, account.id);
    db.prepare("UPDATE tenant_accounts SET last_login_at = datetime('now') WHERE id = ?").run(account.id);
    res.json({ token, must_change_password: !!account.must_change_password });
  });

  // Everything below needs a tenant session.
  r.use((req, res, next) => {
    const m = /^Bearer ([a-f0-9]{64})$/.exec(req.get('authorization') || '');
    const t = m && db.prepare(`SELECT a.id AS account_id, a.customer_id, a.login, a.must_change_password, c.name, c.phone, c.email
      FROM tenant_sessions s JOIN tenant_accounts a ON a.id = s.account_id JOIN customers c ON c.id = a.customer_id
      WHERE s.token = ? AND s.expires_at > datetime('now') AND a.active = 1`).get(m[1]);
    if (!t) throw new HttpError(401, 'Please log in');
    req.tenant = t;
    req.token = m[1];
    // Until a temporary password is changed, only these routes are allowed.
    if (t.must_change_password && !['/me', '/password', '/logout'].includes(req.path)) {
      throw new HttpError(403, 'Please set a new password first');
    }
    next();
  });

  r.get('/me', (req, res) => {
    const s = Object.fromEntries(db.prepare("SELECT key, value FROM settings WHERE key IN ('company_name','currency')").all().map((x) => [x.key, x.value]));
    const t = req.tenant;
    res.json({ name: t.name, phone: t.phone, email: t.email, login: t.login, must_change_password: !!t.must_change_password, ...s });
  });

  r.post('/logout', (req, res) => {
    db.prepare('DELETE FROM tenant_sessions WHERE token = ?').run(req.token);
    res.status(204).end();
  });

  r.post('/password', (req, res) => {
    const { current_password, new_password } = req.body || {};
    const acc = db.prepare('SELECT * FROM tenant_accounts WHERE id = ?').get(req.tenant.account_id);
    if (!verifyPassword(String(current_password || ''), acc.password_hash)) throw new HttpError(400, 'Current password is incorrect');
    if (String(new_password || '').length < 8) throw new HttpError(400, 'New password must be at least 8 characters');
    if (new_password === current_password) throw new HttpError(400, 'Choose a password different from the current one');
    db.prepare('UPDATE tenant_accounts SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(hashPassword(new_password), acc.id);
    db.prepare('DELETE FROM tenant_sessions WHERE account_id = ? AND token != ?').run(acc.id, req.token);
    res.status(204).end();
  });

  const myLeases = (customerId) => db.prepare(`SELECT l.id, l.status, l.monthly_rent, l.deposit, l.start_date, l.end_date, l.property_id,
      p.title AS property_title, p.type AS property_type, p.location, p.unit_number, b.name AS building_name
    FROM leases l JOIN properties p ON p.id = l.property_id LEFT JOIN buildings b ON b.id = p.building_id
    WHERE l.customer_id = ? AND l.status != 'Cancelled'
    ORDER BY CASE l.status WHEN 'Active' THEN 0 WHEN 'Pending' THEN 1 ELSE 2 END, l.start_date DESC`).all(customerId);

  const PUBLIC_INVOICE = (i) => ({
    id: i.id, code: i.code, kind: i.kind, period: i.period, description: i.description, amount: i.amount,
    paid: i.paid, balance: i.balance, due_date: i.due_date, status: i.status, days_overdue: i.days_overdue, unit: unit(i),
  });

  r.get('/summary', (req, res) => {
    const cid = req.tenant.customer_id;
    const invoices = db.prepare(`${billing.invoiceSelect(clock())} WHERE customer_id = ? ORDER BY due_date DESC, id DESC LIMIT 200`).all(cid);
    const open = invoices.filter((i) => i.balance > 0);
    const nextDue = open.filter((i) => i.status !== 'Overdue').sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
    res.json({
      leases: myLeases(cid).map((l) => ({ ...l, unit: unit(l) })),
      balance: Math.round(open.reduce((s, i) => s + i.balance, 0) * 100) / 100,
      overdue: Math.round(open.filter((i) => i.status === 'Overdue').reduce((s, i) => s + i.balance, 0) * 100) / 100,
      next_due: nextDue ? { amount: nextDue.balance, due_date: nextDue.due_date, code: nextDue.code } : null,
      invoices: invoices.map(PUBLIC_INVOICE),
      payments: db.prepare(`SELECT pay.id, pay.amount, pay.paid_on, pay.method, pay.reference, printf('INV%04d', i.id) AS invoice_code, i.kind, i.period
        FROM payments pay JOIN invoices i ON i.id = pay.invoice_id JOIN leases l ON l.id = i.lease_id
        WHERE l.customer_id = ? ORDER BY pay.paid_on DESC, pay.id DESC LIMIT 50`).all(cid),
      open_requests: db.prepare("SELECT COUNT(*) n FROM maintenance_requests WHERE customer_id = ? AND status IN ('Open','In Progress')").get(cid).n,
    });
  });

  r.get('/invoices/:id', (req, res) => {
    const inv = db.prepare(`${billing.invoiceSelect(clock())} WHERE id = ? AND customer_id = ?`).get(req.params.id, req.tenant.customer_id);
    if (!inv) throw new HttpError(404, 'Not found');
    res.json({
      ...PUBLIC_INVOICE(inv),
      payments: db.prepare('SELECT id, amount, paid_on, method, reference FROM payments WHERE invoice_id = ? ORDER BY paid_on, id').all(inv.id),
    });
  });

  // ---- Maintenance
  const mine = (id, req) => {
    const m = maintenance.getRequest(db, id, { forCustomer: req.tenant.customer_id });
    if (!m) throw new HttpError(404, 'Not found');
    // Tenants don't see internal staff fields like cost.
    const { cost, invoice_id, ...rest } = m;
    return rest;
  };

  r.get('/maintenance', (req, res) => {
    res.json(db.prepare(`${maintenance.SELECT} WHERE customer_id = ? ${maintenance.ORDER}`).all(req.tenant.customer_id)
      .map(({ cost, invoice_id, ...rest }) => rest));
  });

  r.get('/maintenance/:id', (req, res) => res.json(mine(req.params.id, req)));

  r.post('/maintenance', (req, res) => {
    reportLimit.check(req);
    const active = db.prepare("SELECT * FROM leases WHERE customer_id = ? AND status = 'Active'").all(req.tenant.customer_id);
    if (!active.length) throw new HttpError(400, 'You need an active rental to report maintenance issues');
    const lease = req.body?.lease_id ? active.find((l) => l.id === Number(req.body.lease_id)) : active.length === 1 ? active[0] : null;
    if (!lease) throw new HttpError(400, 'Choose which unit the problem is in');
    const id = maintenance.createRequest(db, lease, req.body || {}, { reportedBy: 'tenant', authorName: req.tenant.name });
    reportLimit.hit(req);
    res.status(201).json(mine(id, req));
  });

  r.post('/maintenance/:id/comments', (req, res) => {
    const m = mine(req.params.id, req);
    if (m.status === 'Cancelled') throw new HttpError(400, 'This request was cancelled');
    const message = String(req.body?.message || '').trim();
    if (!message) throw new HttpError(400, 'Write a message first');
    tx(db, () => {
      // A tenant replying to a resolved request reopens it.
      if (m.status === 'Resolved') db.prepare("UPDATE maintenance_requests SET status = 'Open', resolved_at = NULL WHERE id = ?").run(m.id);
      maintenance.addUpdate(db, m.id, { authorType: 'tenant', authorName: req.tenant.name, message: message.slice(0, 2000), status: m.status === 'Resolved' ? 'Open' : null });
    });
    res.status(201).json(mine(m.id, req));
  });

  r.post('/maintenance/:id/cancel', (req, res) => {
    const m = mine(req.params.id, req);
    if (m.status !== 'Open') throw new HttpError(400, 'Only requests that have not been started can be cancelled');
    tx(db, () => {
      db.prepare("UPDATE maintenance_requests SET status = 'Cancelled' WHERE id = ?").run(m.id);
      maintenance.addUpdate(db, m.id, { authorType: 'tenant', authorName: req.tenant.name, message: 'Cancelled by tenant', status: 'Cancelled' });
    });
    res.json(mine(m.id, req));
  });

  return r;
}

/** Staff routes for managing tenant logins, mounted at /api/customers/:id/account behind staff auth. */
function accountRouter(db, { smsTransport }) {
  const r = express.Router({ mergeParams: true });

  const customer = (req) => {
    const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id);
    if (!c) throw new HttpError(404, 'Tenant not found');
    return c;
  };
  const loginFor = (c) => {
    const login = billing.normalizePhone(c.phone) || (c.email ? c.email.trim().toLowerCase() : null);
    if (!login) throw new HttpError(400, 'Add a valid phone number or email to this tenant first');
    const taken = db.prepare('SELECT customer_id FROM tenant_accounts WHERE login = ? AND customer_id != ?').get(login, c.id);
    if (taken) throw new HttpError(409, `${login} is already used by another tenant's account`);
    return login;
  };
  const credentialsSms = async (c, login, password) => {
    const company = db.prepare("SELECT value FROM settings WHERE key = 'company_name'").get()?.value || '';
    const text = (pw) => `Hello ${c.name.split(/\s+/)[0]}, your tenant account is ready. Sign in at ${portalUrl()} with ${login} and temporary password ${pw}. ${company}`.trim();
    // The SMS log keeps a masked copy so the password is not stored in plain text.
    return billing.sendSms(db, { customerId: c.id, kind: 'account', to: c.phone, message: text(password), logMessage: text('********') }, smsTransport);
  };

  r.post('/', async (req, res) => {
    const c = customer(req);
    if (db.prepare('SELECT 1 FROM tenant_accounts WHERE customer_id = ?').get(c.id)) throw new HttpError(409, 'This tenant already has an account. Use "Reset password" instead.');
    const login = loginFor(c);
    const password = tempPassword();
    db.prepare('INSERT INTO tenant_accounts (customer_id, login, password_hash) VALUES (?, ?, ?)').run(c.id, login, hashPassword(password));
    const sms = req.body?.send_sms && c.phone ? await credentialsSms(c, login, password) : null;
    res.status(201).json({ login, temp_password: password, portal_url: portalUrl(), sms });
  });

  r.post('/reset', async (req, res) => {
    const c = customer(req);
    const acc = db.prepare('SELECT * FROM tenant_accounts WHERE customer_id = ?').get(c.id);
    if (!acc) throw new HttpError(404, 'This tenant has no account yet');
    const login = loginFor(c); // picks up a changed phone number
    const password = tempPassword();
    tx(db, () => {
      db.prepare('UPDATE tenant_accounts SET login = ?, password_hash = ?, must_change_password = 1, active = 1 WHERE id = ?').run(login, hashPassword(password), acc.id);
      db.prepare('DELETE FROM tenant_sessions WHERE account_id = ?').run(acc.id);
    });
    const sms = req.body?.send_sms && c.phone ? await credentialsSms(c, login, password) : null;
    res.json({ login, temp_password: password, portal_url: portalUrl(), sms });
  });

  r.put('/', (req, res) => {
    const c = customer(req);
    const acc = db.prepare('SELECT * FROM tenant_accounts WHERE customer_id = ?').get(c.id);
    if (!acc) throw new HttpError(404, 'This tenant has no account yet');
    if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'active must be true or false');
    tx(db, () => {
      db.prepare('UPDATE tenant_accounts SET active = ? WHERE id = ?').run(req.body.active ? 1 : 0, acc.id);
      if (!req.body.active) db.prepare('DELETE FROM tenant_sessions WHERE account_id = ?').run(acc.id);
    });
    res.json({ active: req.body.active });
  });

  return r;
}

module.exports = { tenantRouter, accountRouter, normalizeLogin, tempPassword };
