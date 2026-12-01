const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { open } = require('../src/db');
const { createApp, monthsBetween } = require('../src/app');
const { ensureAdmin, seedSampleData } = require('../src/seed');

let server, base, origin, token, uploadDir;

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
  const db = open(':memory:');
  ensureAdmin(db);
  seedSampleData(db);
  server = createApp(db, { uploadDir }).listen(0);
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

test('dashboard and reports compute rental income', async () => {
  const d = (await call('/dashboard')).body;
  assert.ok(d.totals.monthly_income > 0);
  assert.ok(d.totals.occupancy > 0 && d.totals.occupancy <= 100);
  const y = new Date().getFullYear();
  const r = (await call(`/reports?from=${y}-01-01&to=${y}-12-31`)).body;
  assert.equal(r.monthly.length, 12);
  // January: lease 1 (35,000) + ended bedsitter lease (15,000)
  assert.equal(r.monthly[0].rent, 50000);
  assert.ok(r.total_rent > 0);
  assert.deepEqual(monthsBetween('2025-11-15', '2026-02-01'), ['2025-11', '2025-12', '2026-01', '2026-02']);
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
