const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { open } = require('../src/db');
const { createApp } = require('../src/app');
const { ensureAdmin, seedSampleData, DEMO_TENANT } = require('../src/seed');

const TODAY = '2026-12-04';
let server, base, staff, uploadDir, db;

async function call(p, { method = 'GET', body, token } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const tenantLogin = async (login, password) => (await call('/tenant/login', { method: 'POST', body: { login, password } }));
const customerByName = async (name) => (await call(`/customers?q=${encodeURIComponent(name)}`, { token: staff })).body[0];

before(async () => {
  uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pms-portal-'));
  db = open(':memory:');
  ensureAdmin(db);
  seedSampleData(db, TODAY);
  server = createApp(db, { uploadDir, clock: () => TODAY }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  staff = (await call('/auth/login', { method: 'POST', body: { email: 'admin@example.com', password: 'admin12345' } })).body.token;
});
after(() => {
  server.close();
  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test('staff create a tenant login; the tenant must change the temporary password first', async () => {
  const brian = await customerByName('Brian');
  assert.equal(brian.portal_status, 'None');
  const acc = await call(`/customers/${brian.id}/account`, { method: 'POST', token: staff, body: { send_sms: true } });
  assert.equal(acc.status, 201);
  assert.equal(acc.body.login, '+254712000102');
  assert.match(acc.body.temp_password, /^[a-z2-9]{8}$/);
  assert.equal((await call(`/customers/${brian.id}/account`, { method: 'POST', token: staff })).status, 409);
  assert.equal((await customerByName('Brian')).portal_status, 'Active');

  // The SMS log never stores the password
  const sms = (await call('/messages?q=tenant account', { token: staff })).body[0];
  assert.ok(sms.message.includes('********'));
  assert.ok(!sms.message.includes(acc.body.temp_password));

  // Any common phone format works as the login
  assert.equal((await tenantLogin('0712000102', 'wrong-password')).status, 401);
  const login = await tenantLogin('0712 000 102', acc.body.temp_password);
  assert.equal(login.status, 200);
  assert.equal(login.body.must_change_password, true);
  const t = login.body.token;
  assert.equal((await call('/tenant/summary', { token: t })).status, 403);
  assert.equal((await call('/tenant/me', { token: t })).body.name, 'Brian Otieno');
  assert.equal((await call('/tenant/password', { method: 'POST', token: t, body: { current_password: acc.body.temp_password, new_password: 'short' } })).status, 400);
  assert.equal((await call('/tenant/password', { method: 'POST', token: t, body: { current_password: acc.body.temp_password, new_password: 'brian-new-pass' } })).status, 204);
  assert.equal((await call('/tenant/summary', { token: t })).status, 200);
});

test('a tenant only sees their own rentals, invoices and payments', async () => {
  const t = (await tenantLogin(DEMO_TENANT.login, DEMO_TENANT.password)).body.token;
  const s = (await call('/tenant/summary', { token: t })).body;
  assert.equal(s.leases.length, 1);
  assert.equal(s.leases[0].unit, 'Roysambu Heights A1');
  assert.ok(s.invoices.length > 0);
  assert.ok(s.invoices.every((i) => i.unit === 'Roysambu Heights A1'));
  assert.ok(s.payments.length > 0);

  const alice = await customerByName('Alice');
  const staffView = (await call(`/invoices?customer_id=${alice.id}`, { token: staff })).body;
  assert.deepEqual(s.invoices.map((i) => i.id).sort(), staffView.map((i) => i.id).sort());

  // Someone else's invoice is invisible
  const other = (await call('/invoices?q=Hellen', { token: staff })).body[0];
  assert.equal((await call(`/tenant/invoices/${other.id}`, { token: t })).status, 404);
  assert.equal((await call(`/tenant/invoices/${s.invoices[0].id}`, { token: t })).status, 200);
});

test('tenant and staff tokens cannot be swapped', async () => {
  const t = (await tenantLogin(DEMO_TENANT.login, DEMO_TENANT.password)).body.token;
  assert.equal((await call('/properties', { token: t })).status, 401);
  assert.equal((await call('/maintenance', { token: t })).status, 401);
  assert.equal((await call('/tenant/me', { token: staff })).status, 401);
});

test('maintenance: a category is required, "Other" must be specified, and tenants see only their own', async () => {
  const t = (await tenantLogin(DEMO_TENANT.login, DEMO_TENANT.password)).body.token;
  const bad1 = await call('/tenant/maintenance', { method: 'POST', token: t, body: { title: 'Broken window' } });
  assert.equal(bad1.status, 400);
  const bad2 = await call('/tenant/maintenance', { method: 'POST', token: t, body: { category: 'Roofing', title: 'Leak' } });
  assert.equal(bad2.status, 400);
  const bad3 = await call('/tenant/maintenance', { method: 'POST', token: t, body: { category: 'Other', title: 'Broken window' } });
  assert.equal(bad3.status, 400);
  assert.match(bad3.body.error, /specify/);

  const ok = await call('/tenant/maintenance', { method: 'POST', token: t, body: { category: 'Other', other_category: 'Window', title: 'Cracked bedroom window', priority: 'Urgent' } });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.category_label, 'Other: Window');
  assert.equal(ok.body.status, 'Open');
  assert.equal(ok.body.reported_by, 'tenant');
  assert.equal(ok.body.updates[0].message, 'Request submitted');
  assert.ok(!('cost' in ok.body));

  const mine = (await call('/tenant/maintenance', { token: t })).body;
  assert.ok(mine.every((m) => m.customer_name === 'Alice Wanjiku'));
  const brians = (await call('/maintenance?q=Brian', { token: staff })).body[0];
  assert.equal((await call(`/tenant/maintenance/${brians.id}`, { token: t })).status, 404);
  assert.equal((await call(`/tenant/maintenance/${brians.id}/cancel`, { method: 'POST', token: t })).status, 404);

  const cancelled = await call(`/tenant/maintenance/${ok.body.id}/cancel`, { method: 'POST', token: t });
  assert.equal(cancelled.body.status, 'Cancelled');
});

test('staff update a request: status change notifies the tenant, repair cost can be charged once', async () => {
  const req = (await call('/maintenance?q=power in the bedroom', { token: staff })).body[0];
  assert.equal(req.status, 'Open');
  const upd = await call(`/maintenance/${req.id}`, { method: 'PUT', token: staff, body: { status: 'In Progress', assigned_to: 'Peter (electrician)', comment: 'Electrician on the way' } });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.sms.status, 'Logged');
  const last = upd.body.updates.at(-1);
  assert.equal(last.status, 'In Progress');
  assert.match(last.message, /Electrician on the way.*Assigned to Peter/);
  const sms = (await call('/messages?q=maintenance request', { token: staff })).body[0];
  assert.match(sms.message, /M002 \(Electricity: No power in the bedroom sockets\) is now being worked on by Peter/);

  assert.equal((await call(`/maintenance/${req.id}/charge`, { method: 'POST', token: staff })).status, 400);
  await call(`/maintenance/${req.id}`, { method: 'PUT', token: staff, body: { status: 'Resolved', cost: 2500, notify: false } });
  const charged = await call(`/maintenance/${req.id}/charge`, { method: 'POST', token: staff });
  assert.equal(charged.status, 201);
  const inv = (await call(`/invoices/${charged.body.invoice_id}`, { token: staff })).body;
  assert.equal(inv.kind, 'Repair');
  assert.equal(inv.amount, 2500);
  assert.equal(inv.customer_name, 'Brian Otieno');
  assert.equal((await call(`/maintenance/${req.id}/charge`, { method: 'POST', token: staff })).status, 409);

  // "Other" needs a description when staff change the category too
  assert.equal((await call(`/maintenance/${req.id}`, { method: 'PUT', token: staff, body: { category: 'Other' } })).status, 400);
});

test('a tenant replying to a resolved request reopens it', async () => {
  const t = (await tenantLogin(DEMO_TENANT.login, DEMO_TENANT.password)).body.token;
  const sink = (await call('/tenant/maintenance', { token: t })).body.find((m) => m.title.includes('sink'));
  await call(`/maintenance/${sink.id}`, { method: 'PUT', token: staff, body: { status: 'Resolved', notify: false } });
  const reply = await call(`/tenant/maintenance/${sink.id}/comments`, { method: 'POST', token: t, body: { message: 'Still leaking a bit' } });
  assert.equal(reply.status, 201);
  assert.equal(reply.body.status, 'Open');
  assert.equal(reply.body.updates.at(-1).author_type, 'tenant');
});

test('disabling an account signs the tenant out; reset issues a new temporary password', async () => {
  const brian = await customerByName('Brian');
  const t = (await tenantLogin('0712000102', 'brian-new-pass')).body.token;
  assert.equal((await call('/tenant/me', { token: t })).status, 200);
  await call(`/customers/${brian.id}/account`, { method: 'PUT', token: staff, body: { active: false } });
  assert.equal((await call('/tenant/me', { token: t })).status, 401);
  assert.equal((await tenantLogin('0712000102', 'brian-new-pass')).status, 401);

  const reset = await call(`/customers/${brian.id}/account/reset`, { method: 'POST', token: staff });
  assert.equal(reset.status, 200);
  const again = await tenantLogin('+254712000102', reset.body.temp_password);
  assert.equal(again.status, 200);
  assert.equal(again.body.must_change_password, true);
});

test('staff cannot create a login for a tenant with no phone or email', async () => {
  const c = (await call('/customers', { method: 'POST', token: staff, body: { name: 'No Contact' } })).body;
  const r = await call(`/customers/${c.id}/account`, { method: 'POST', token: staff });
  assert.equal(r.status, 400);
});
