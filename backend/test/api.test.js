const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { open } = require('../src/db');
const { createApp, monthsBetween } = require('../src/app');
const billing = require('../src/billing');
const { DatabaseSync } = require('node:sqlite');

const TODAY = '2026-12-04';
const sentSms = [];
const fakeTransport = async (cfg, phone, message) => { sentSms.push({ phone, message }); return { status: 'Sent', detail: 'ATPid_test' }; };
const { ensureAdmin, seedSampleData } = require('../src/seed');

let server, base, origin, token, uploadDir, db;

async function call(p, { method = 'GET', body, auth = true, raw, type } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: {
      'Content-Type': type || 'application/json',
      ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

before(async () => {
  uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pms-uploads-'));
  db = open(':memory:');
  ensureAdmin(db);
  seedSampleData(db, TODAY);
  server = createApp(db, { uploadDir, clock: () => TODAY, smsTransport: fakeTransport }).listen(0);
  await new Promise((r) => server.once('listening', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  base = `${origin}/api`;
  const r = await call('/auth/login', { method: 'POST', body: { email: 'admin@example.com', password: 'admin12345' }, auth: false });
  assert.equal(r.status, 200);
  token = r.body.token;
});
after(() => {
  server.close();
  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test('rejects unauthenticated requests and bad logins', async () => {
  assert.equal((await call('/properties', { auth: false })).status, 401);
  assert.equal((await call('/auth/login', { method: 'POST', body: { email: 'admin@example.com', password: 'nope' }, auth: false })).status, 401);
});

test('property CRUD uses rental categories', async () => {
  assert.equal((await call('/properties', { method: 'POST', body: { title: 'X', type: 'Villa', location: 'Y', rent: 1 } })).status, 400);
  const c = await call('/properties', { method: 'POST', body: { title: 'Test Bedsitter', type: 'Bedsitter', location: 'Ruaka', rent: 8000, bathrooms: '' } });
  assert.equal(c.status, 201);
  assert.equal(c.body.status, 'Available');
  assert.equal(c.body.bathrooms, null);
  const u = await call(`/properties/${c.body.id}`, { method: 'PUT', body: { rent: 8500 } });
  assert.equal(u.body.rent, 8500);
  assert.equal((await call('/properties?q=Ruaka')).body.length, 1);
  assert.equal((await call(`/properties/${c.body.id}`, { method: 'DELETE' })).status, 204);
});

test('leases drive property status, prevent double letting, and block deletion', async () => {
  const p = (await call('/properties', { method: 'POST', body: { title: 'Lease Flat', type: 'Two Bedroom', location: 'Mombasa', rent: 40000 } })).body;
  const cu = (await call('/customers', { method: 'POST', body: { name: 'Jane Doe', phone: '0700' } })).body;
  assert.equal(cu.type, 'Tenant');
  const lease = { property_id: p.id, customer_id: cu.id, monthly_rent: 40000, start_date: '2024-01-01' };
  const d = (await call('/leases', { method: 'POST', body: lease })).body;
  assert.equal(d.status, 'Pending');
  assert.equal((await call(`/properties/${p.id}`)).body.status, 'Reserved');
  assert.equal((await call('/leases', { method: 'POST', body: lease })).status, 409);
  await call(`/leases/${d.id}`, { method: 'PUT', body: { status: 'Active' } });
  assert.equal((await call(`/properties/${p.id}`)).body.status, 'Rented');
  assert.equal((await call(`/leases/${d.id}`, { method: 'PUT', body: { end_date: '2023-01-01' } })).status, 400);
  assert.equal((await call(`/properties/${p.id}`, { method: 'DELETE' })).status, 409);
  await call(`/leases/${d.id}`, { method: 'PUT', body: { status: 'Ended', end_date: '2024-06-30' } });
  assert.equal((await call(`/properties/${p.id}`)).body.status, 'Available');
  assert.equal((await call('/leases', { method: 'POST', body: lease })).status, 201);
});

test('photo upload accepts real images only and serves them publicly', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  const bad = await call('/properties/1/photo', { method: 'POST', raw: Buffer.from('<svg onload=alert(1)>'), type: 'image/png' });
  assert.equal(bad.status, 400);
  const ok = await call('/properties/1/photo', { method: 'POST', raw: png, type: 'image/png' });
  assert.equal(ok.status, 200);
  assert.match(ok.body.photo, /^[a-f0-9]{32}\.png$/);
  const img = await fetch(`${origin}/uploads/${ok.body.photo}`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal((await call('/properties/1/photo', { method: 'DELETE' })).status, 204);
  assert.equal((await fetch(`${origin}/uploads/${ok.body.photo}`)).status, 404);
});

test('public endpoints list available properties and accept enquiries', async () => {
  const props = await call('/public/properties', { auth: false });
  assert.equal(props.status, 200);
  assert.ok(props.body.length > 0);
  assert.ok(props.body.every((p) => p.status === 'Available'));
  assert.ok(props.body.every((p) => !('rent' in p) && !('deposit' in p)), 'prices must not be public');
  assert.equal((await call('/public/properties?type=Mansion', { auth: false })).body.every((p) => p.type === 'Mansion'), true);
  assert.equal((await call('/public/info', { auth: false })).body.currency, 'KES');
  assert.equal((await call('/public/enquiries', { method: 'POST', body: { name: 'No Contact' }, auth: false })).status, 400);
  const e = await call('/public/enquiries', { method: 'POST', body: { name: 'Web Visitor', phone: '0711', property_id: props.body[0].id, message: 'Is it available?' }, auth: false });
  assert.equal(e.status, 201);
  const leads = (await call('/leads?q=Web Visitor')).body;
  assert.equal(leads[0].source, 'Website');
  assert.equal(leads[0].property_id, props.body[0].id);
});

test('lead conversion creates a tenant', async () => {
  const l = (await call('/leads', { method: 'POST', body: { name: 'Lead Person', phone: '0700' } })).body;
  const c = await call(`/leads/${l.id}/convert`, { method: 'POST', body: {} });
  assert.equal(c.status, 201);
  assert.equal(c.body.type, 'Tenant');
  assert.equal((await call(`/leads/${l.id}/convert`, { method: 'POST' })).status, 400);
});

test('dashboard and reports compute rent, collections and arrears', async () => {
  const d = (await call('/dashboard')).body;
  assert.ok(d.totals.monthly_income > 0);
  assert.ok(d.totals.occupancy > 0 && d.totals.occupancy <= 100);
  assert.equal(d.totals.arrears, 85500);
  assert.equal(d.totals.tenants_in_arrears, 3);
  assert.ok(d.totals.collected_this_month > 0);
  assert.equal(d.top_arrears[0].customer_name, 'Hellen Atieno');
  const r = (await call('/reports?from=2026-01-01&to=2026-12-31')).body;
  assert.equal(r.monthly.length, 12);
  assert.ok(r.total_invoiced > 0 && r.total_collected > 0 && r.total_collected < r.total_invoiced);
  assert.deepEqual(monthsBetween('2025-11-15', '2026-02-01'), ['2025-11', '2025-12', '2026-01', '2026-02']);
});

test('buildings: bulk units, defaults from the building, stats, and delete protection', async () => {
  const b = await call('/buildings', { method: 'POST', body: { name: 'Ruaka Gardens', location: 'Ruaka, Kiambu' } });
  assert.equal(b.status, 201);
  assert.equal((await call('/buildings', { method: 'POST', body: { name: 'ruaka gardens', location: 'x' } })).status, 409);
  const bulk = await call(`/buildings/${b.body.id}/units`, { method: 'POST', body: { prefix: 'C', start: 1, count: 5, type: 'Bedsitter', rent: 8000, deposit: 8000 } });
  assert.equal(bulk.status, 201);
  assert.deepEqual(bulk.body.created, ['C1', 'C2', 'C3', 'C4', 'C5']);
  const again = await call(`/buildings/${b.body.id}/units`, { method: 'POST', body: { prefix: 'C', start: 4, count: 3, type: 'Bedsitter', rent: 8000 } });
  assert.deepEqual(again.body, { created: ['C6'], skipped: ['C4', 'C5'] });
  assert.equal((await call(`/buildings/${b.body.id}/units`, { method: 'POST', body: { count: 500, type: 'Bedsitter', rent: 1 } })).status, 400);

  // A single unit added through the properties form gets its title and location from the building
  const u = await call('/properties', { method: 'POST', body: { building_id: b.body.id, unit_number: 'D1', type: 'One Bedroom', rent: 15000 } });
  assert.equal(u.status, 201);
  assert.equal(u.body.title, 'Ruaka Gardens D1');
  assert.equal(u.body.location, 'Ruaka, Kiambu');
  assert.equal(u.body.building_name, 'Ruaka Gardens');
  assert.equal((await call('/properties', { method: 'POST', body: { building_id: b.body.id, unit_number: 'd1', type: 'Shop', rent: 1 } })).status, 409);
  assert.equal((await call('/properties', { method: 'POST', body: { type: 'Shop', rent: 1 } })).status, 400);

  const units = (await call(`/properties?building_id=${b.body.id}`)).body;
  assert.equal(units.length, 7);
  const stats = (await call(`/buildings/${b.body.id}`)).body;
  assert.equal(stats.units, 7);
  assert.equal(stats.vacant, 7);
  assert.equal((await call(`/buildings/${b.body.id}`, { method: 'DELETE' })).status, 409);

  const roysambu = (await call('/buildings?q=Roysambu')).body[0];
  assert.equal(roysambu.units, 10);
  assert.equal(roysambu.arrears, 18000 + 9500 + 18000); // David (2 overdue months) + Brian (1)
});

test('invoices: generation is idempotent; payments update status; overpayment and duplicate references are rejected', async () => {
  const gen = await call('/invoices/generate', { method: 'POST', body: { period: '2026-12' } });
  assert.equal(gen.body.created, 0, 'seed already invoiced December');
  assert.equal((await call('/invoices/generate', { method: 'POST', body: { period: '2026-13' } })).status, 400);

  const inv = (await call('/invoices?q=Brian&period=2026-12')).body[0];
  assert.equal(inv.status, 'Unpaid');
  assert.equal(inv.due_date, '2026-12-05');

  const over = await call(`/invoices/${inv.id}/payments`, { method: 'POST', body: { amount: inv.balance + 1, paid_on: TODAY, method: 'M-Pesa' } });
  assert.equal(over.status, 400);
  const part = await call(`/invoices/${inv.id}/payments`, { method: 'POST', body: { amount: 4000, paid_on: TODAY, method: 'M-Pesa', reference: 'sla12bc34d' } });
  assert.equal(part.body.status, 'Partially Paid');
  assert.equal(part.body.balance, 5500);
  const dup = await call(`/invoices/${inv.id}/payments`, { method: 'POST', body: { amount: 1, paid_on: TODAY, method: 'M-Pesa', reference: 'SLA12BC34D' } });
  assert.equal(dup.status, 409);
  const full = await call(`/invoices/${inv.id}/payments`, { method: 'POST', body: { amount: 5500, paid_on: TODAY, method: 'Cash' } });
  assert.equal(full.body.status, 'Paid');
  const detail = (await call(`/invoices/${inv.id}`)).body;
  assert.equal(detail.payments.length, 2);
  assert.equal(detail.payments[0].reference, 'SLA12BC34D');
  assert.equal((await call(`/invoices/${inv.id}`, { method: 'DELETE' })).status, 409);
  assert.equal((await call(`/invoices/${inv.id}`, { method: 'PUT', body: { amount: 100 } })).status, 400);

  // One-off charges are allowed alongside rent; a second rent invoice for the same month is not
  const extra = await call('/invoices', { method: 'POST', body: { lease_id: inv.lease_id, kind: 'Water', period: '2026-12', amount: 650, due_date: '2026-12-10' } });
  assert.equal(extra.status, 201);
  const dupRent = await call('/invoices', { method: 'POST', body: { lease_id: inv.lease_id, kind: 'Rent', period: '2026-12', amount: 1, due_date: '2026-12-10' } });
  assert.equal(dupRent.status, 409);
  assert.equal((await call(`/invoices/${extra.body.id}`, { method: 'DELETE' })).status, 204);
});

test('activating a tenancy invoices the current month; ending it drops later unpaid invoices', async () => {
  const unit = (await call('/properties?q=Roysambu Heights A6')).body[0];
  const t = (await call('/customers', { method: 'POST', body: { name: 'New Tenant', phone: '0711 222 333' } })).body;
  const lease = (await call('/leases', { method: 'POST', body: { property_id: unit.id, customer_id: t.id, monthly_rent: 9500, start_date: '2026-11-15', status: 'Active' } })).body;
  let invs = (await call(`/invoices?lease_id=${lease.id}`)).body;
  assert.equal(invs.length, 1);
  assert.equal(invs[0].period, '2026-12');
  assert.equal((await call(`/leases/${lease.id}`, { method: 'PUT', body: { status: 'Ended', end_date: '2026-11-30' } })).status, 200);
  invs = (await call(`/invoices?lease_id=${lease.id}`)).body;
  assert.equal(invs.length, 0);
});

test('arrears and SMS: logged when not configured, sent when configured, phone numbers normalised', async () => {
  assert.equal(billing.normalizePhone('0712 345 678'), '+254712345678');
  assert.equal(billing.normalizePhone('0110-123456'), '+254110123456');
  assert.equal(billing.normalizePhone('254712345678'), '+254712345678');
  assert.equal(billing.normalizePhone('712345678'), '+254712345678');
  assert.equal(billing.normalizePhone('12'), null);

  const a = (await call('/arrears')).body;
  assert.ok(a.tenants.length >= 2);
  assert.ok(a.totals.b90 > 0);

  const logged = (await call('/arrears/remind-all', { method: 'POST' })).body;
  assert.equal(logged.Logged, a.tenants.length);
  assert.equal(sentSms.length, 0);
  const msgs = (await call('/messages')).body;
  assert.match(msgs[0].message, /overdue balance of KES/);
  assert.equal(msgs[0].to_phone.startsWith('+254'), true);

  process.env.AT_USERNAME = 'sandbox';
  process.env.AT_API_KEY = 'test-key';
  try {
    assert.equal((await call('/settings')).body.sms_configured, true);
    const one = await call(`/arrears/${a.tenants[0].customer_id}/remind`, { method: 'POST' });
    assert.equal(one.body.status, 'Sent');
    assert.equal(sentSms.length, 1);
    assert.match(sentSms[0].message, /^Dear \w+, you have an overdue balance/);
  } finally {
    delete process.env.AT_USERNAME;
    delete process.env.AT_API_KEY;
  }
  assert.equal((await call('/arrears/999999/remind', { method: 'POST' })).status, 400);
});

test('automatic reminders: due-soon once per invoice, arrears at most weekly', async () => {
  const before = db.prepare('SELECT COUNT(*) n FROM sms_messages').get().n;
  const r1 = await billing.runReminders(db, TODAY, fakeTransport);
  assert.ok(r1.due_soon > 0, 'December rent is due within 3 days');
  assert.equal(r1.arrears, 0, 'arrears were already reminded today');
  const r2 = await billing.runReminders(db, TODAY, fakeTransport);
  assert.deepEqual(r2, { due_soon: 0, arrears: 0 });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sms_messages').get().n, before + r1.due_soon);
});

test('billing settings are validated', async () => {
  assert.equal((await call('/settings', { method: 'PUT', body: { rent_due_day: '31' } })).status, 400);
  assert.equal((await call('/settings', { method: 'PUT', body: { auto_reminders: 'yes' } })).status, 400);
  const ok = (await call('/settings', { method: 'PUT', body: { rent_due_day: '1', auto_reminders: 'on', reminder_days_before: '2' } })).body;
  assert.equal(ok.rent_due_day, '1');
  await call('/settings', { method: 'PUT', body: { rent_due_day: '5', auto_reminders: 'off', reminder_days_before: '3' } });
});

test('an existing v2 database is upgraded in place without losing data', () => {
  const file = path.join(uploadDir, 'v2.db');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE properties (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, type TEXT NOT NULL,
    location TEXT NOT NULL, rent REAL NOT NULL, deposit REAL, bathrooms INTEGER, size_sqft REAL,
    status TEXT NOT NULL DEFAULT 'Available', description TEXT, photo TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO properties (title, type, location, rent) VALUES ('Old Flat', 'Bedsitter', 'Ruiru', 7000);
    PRAGMA user_version = 2;`);
  old.close();
  const upgraded = open(file);
  const row = upgraded.prepare('SELECT * FROM properties').get();
  assert.equal(row.title, 'Old Flat');
  assert.ok('building_id' in row && 'unit_number' in row);
  assert.equal(upgraded.prepare('PRAGMA user_version').get().user_version, 4);
  assert.ok(upgraded.prepare("SELECT 1 FROM sqlite_master WHERE name = 'maintenance_requests'").get());
  assert.deepEqual(fs.readdirSync(uploadDir).filter((f) => f.includes('backup')), [], 'v2 must not be moved aside');
  upgraded.close();
});

test('agents cannot manage users or settings', async () => {
  assert.equal((await call('/users', { method: 'POST', body: { name: 'Agent A', email: 'a@example.com', password: 'password1', role: 'agent' } })).status, 201);
  const login = await call('/auth/login', { method: 'POST', body: { email: 'a@example.com', password: 'password1' }, auth: false });
  const adminToken = token;
  token = login.body.token;
  try {
    assert.equal((await call('/users')).status, 403);
    assert.equal((await call('/settings', { method: 'PUT', body: { currency: 'USD' } })).status, 403);
    assert.equal((await call('/properties')).status, 200);
  } finally {
    token = adminToken;
  }
});

test('CORS allows only the configured frontend origin', async () => {
  const pre = await fetch(`${base}/properties`, { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'GET' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const other = await fetch(`${base}/health`, { headers: { Origin: 'http://evil.example' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});

test('login is locked after repeated failures, even with the right password', async () => {
  for (let i = 0; i < 9; i++) await call('/auth/login', { method: 'POST', body: { email: 'admin@example.com', password: 'wrong' }, auth: false });
  const locked = await call('/auth/login', { method: 'POST', body: { email: 'admin@example.com', password: 'admin12345' }, auth: false });
  assert.equal(locked.status, 429);
});
