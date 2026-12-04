/**
 * Rent invoicing, arrears and SMS reminders.
 *
 * Invoice status is derived, never stored:
 *   Paid            balance <= 0
 *   Overdue         balance > 0 and due date has passed
 *   Partially Paid  some payment made, not yet due
 *   Unpaid          nothing paid, not yet due
 */

const SMS_DEDUPE_DAYS = 7; // don't repeat an arrears reminder to the same tenant within this many days

/** Today's date (YYYY-MM-DD) in the server's local time zone. Set TZ=Africa/Nairobi if needed. */
function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + n);
  return todayStr(d);
}

function daysBetween(a, b) {
  return Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86_400_000);
}

const assertDate = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`Invalid date: ${s}`);
  return s;
};

/** Invoices with paid/balance/status computed. `today` is inlined after strict validation. */
function invoiceSelect(today) {
  const t = assertDate(today);
  return `SELECT * FROM (
    SELECT x.*, round(x.amount - x.paid, 2) AS balance,
      CASE WHEN x.amount - x.paid <= 0.005 THEN 'Paid'
           WHEN x.due_date < '${t}' THEN 'Overdue'
           WHEN x.paid > 0 THEN 'Partially Paid'
           ELSE 'Unpaid' END AS status,
      CASE WHEN x.amount - x.paid > 0.005 AND x.due_date < '${t}'
           THEN CAST(julianday('${t}') - julianday(x.due_date) AS INTEGER) ELSE 0 END AS days_overdue
    FROM (
      SELECT i.*, printf('INV%04d', i.id) AS code,
        l.customer_id, l.property_id, l.status AS lease_status,
        c.name AS customer_name, c.phone AS customer_phone,
        p.title AS property_title, p.unit_number, p.building_id, b.name AS building_name,
        COALESCE((SELECT SUM(pay.amount) FROM payments pay WHERE pay.invoice_id = i.id), 0) AS paid
      FROM invoices i
      JOIN leases l ON l.id = i.lease_id
      JOIN customers c ON c.id = l.customer_id
      JOIN properties p ON p.id = l.property_id
      LEFT JOIN buildings b ON b.id = p.building_id
    ) x
  ) inv`;
}

const getSetting = (db, key, fallback) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? fallback;

/**
 * Create the rent invoice for `period` (YYYY-MM) for every tenancy in force that month.
 * Safe to run repeatedly: an existing rent invoice for the same tenancy and month is skipped.
 * Pass leaseId to invoice a single tenancy.
 */
function generateRentInvoices(db, period, { leaseId } = {}) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('period must be YYYY-MM');
  const dueDay = Math.min(Math.max(parseInt(getSetting(db, 'rent_due_day', '5'), 10) || 5, 1), 28);
  const first = `${period}-01`;
  const last = `${period}-31`;
  const leases = db.prepare(`
    SELECT l.id, l.monthly_rent, l.start_date FROM leases l
    WHERE (l.status = 'Active' OR (l.status = 'Ended' AND l.end_date IS NOT NULL))
      AND l.start_date <= ? AND (l.end_date IS NULL OR l.end_date >= ?)
      ${leaseId ? 'AND l.id = ?' : ''}
      AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.lease_id = l.id AND i.period = ? AND i.kind = 'Rent')
  `).all(...[last, first, ...(leaseId ? [leaseId] : []), period]);

  const ins = db.prepare(`INSERT INTO invoices (lease_id, kind, period, description, amount, due_date)
                          VALUES (?, 'Rent', ?, ?, ?, ?)`);
  const monthName = new Date(`${first}T00:00:00`).toLocaleString('en-GB', { month: 'long', year: 'numeric' });
  let created = 0;
  for (const l of leases) {
    // A tenancy starting after the usual due day is due on its start date that month.
    let due = `${period}-${String(dueDay).padStart(2, '0')}`;
    if (l.start_date > due) due = l.start_date;
    ins.run(l.id, period, `Rent for ${monthName}`, l.monthly_rent, due);
    created++;
  }
  return { period, created };
}

// ---------------------------------------------------------------- SMS

/** Convert local Kenyan formats (07.., 01.., 7.., 254..) to E.164 (+254...). Returns null if unusable. */
function normalizePhone(raw) {
  let p = String(raw || '').replace(/[\s\-().]/g, '');
  if (!p) return null;
  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  else if (/^0[17]\d{8}$/.test(p)) p = `+254${p.slice(1)}`;
  else if (/^[17]\d{8}$/.test(p)) p = `+254${p}`;
  else if (/^254\d{9}$/.test(p)) p = `+${p}`;
  return /^\+\d{10,15}$/.test(p) ? p : null;
}

function smsConfig() {
  const username = process.env.AT_USERNAME;
  const apiKey = process.env.AT_API_KEY;
  if (!username || !apiKey) return null;
  return {
    username,
    apiKey,
    from: process.env.AT_SENDER_ID || undefined,
    url: username === 'sandbox'
      ? 'https://api.sandbox.africastalking.com/version1/messaging'
      : 'https://api.africastalking.com/version1/messaging',
  };
}

/**
 * Send one SMS and record it in sms_messages.
 * Without Africa's Talking credentials the message is only recorded (status "Logged").
 * `logMessage` (optional) is what gets stored instead of `message`, e.g. with a password masked.
 * `transport` can be injected in tests.
 */
async function sendSms(db, { customerId = null, invoiceId = null, kind, to, message, logMessage }, transport = africasTalking) {
  const phone = normalizePhone(to);
  const log = db.prepare(`INSERT INTO sms_messages (customer_id, invoice_id, kind, to_phone, message, status, detail)
                          VALUES (?, ?, ?, ?, ?, ?, ?)`);
  if (!phone) {
    log.run(customerId, invoiceId, kind, String(to || '-'), logMessage ?? message, 'Failed', 'Missing or invalid phone number');
    return { status: 'Failed', detail: 'Missing or invalid phone number' };
  }
  const cfg = smsConfig();
  let status = 'Logged';
  let detail = 'SMS sending is not configured (set AT_USERNAME and AT_API_KEY); message recorded only.';
  if (cfg) {
    try {
      ({ status, detail } = await transport(cfg, phone, message));
    } catch (e) {
      status = 'Failed';
      detail = e.message;
    }
  }
  log.run(customerId, invoiceId, kind, phone, logMessage ?? message, status, detail);
  return { status, detail };
}

async function africasTalking(cfg, phone, message) {
  const body = new URLSearchParams({ username: cfg.username, to: phone, message });
  if (cfg.from) body.set('from', cfg.from);
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { apiKey: cfg.apiKey, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  if (!res.ok) return { status: 'Failed', detail: `HTTP ${res.status}: ${text.slice(0, 200)}` };
  let data;
  try { data = JSON.parse(text); } catch { return { status: 'Failed', detail: `Unexpected response: ${text.slice(0, 200)}` }; }
  const r = data?.SMSMessageData?.Recipients?.[0];
  if (r?.status === 'Success') return { status: 'Sent', detail: `${r.messageId || ''} ${r.cost || ''}`.trim() };
  return { status: 'Failed', detail: r?.status || data?.SMSMessageData?.Message || 'Unknown error' };
}

// ---------------------------------------------------------------- Messages

function fmtAmount(db, n) {
  return `${getSetting(db, 'currency', 'KES')} ${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || 'Tenant';
const unitLabel = (inv) => (inv.building_name && inv.unit_number ? `${inv.building_name} ${inv.unit_number}` : inv.property_title);
const prettyDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function invoiceMessage(db, inv, today) {
  const company = getSetting(db, 'company_name', '');
  const what = inv.kind === 'Rent' ? 'rent' : inv.kind.toLowerCase();
  if (inv.due_date < today) {
    return `Dear ${firstName(inv.customer_name)}, your ${what} of ${fmtAmount(db, inv.balance)} for ${unitLabel(inv)} was due on ${prettyDate(inv.due_date)} and is overdue. Kindly pay as soon as possible. ${company}`.trim();
  }
  return `Dear ${firstName(inv.customer_name)}, your ${what} of ${fmtAmount(db, inv.balance)} for ${unitLabel(inv)} is due on ${prettyDate(inv.due_date)}. Thank you. ${company}`.trim();
}

function arrearsMessage(db, name, total) {
  const company = getSetting(db, 'company_name', '');
  return `Dear ${firstName(name)}, you have an overdue balance of ${fmtAmount(db, total)} on your rent account. Kindly clear it as soon as possible. ${company}`.trim();
}

// ---------------------------------------------------------------- Arrears

/** Overdue balances grouped by tenant, with ageing buckets. */
function arrears(db, today) {
  const rows = db.prepare(`${invoiceSelect(today)} WHERE status = 'Overdue' ORDER BY due_date`).all();
  const byCustomer = new Map();
  for (const inv of rows) {
    let t = byCustomer.get(inv.customer_id);
    if (!t) {
      t = { customer_id: inv.customer_id, customer_name: inv.customer_name, customer_phone: inv.customer_phone,
        units: new Set(), invoices: 0, total: 0, oldest_due: inv.due_date, days_overdue: inv.days_overdue,
        b0_30: 0, b31_60: 0, b61_90: 0, b90: 0 };
      byCustomer.set(inv.customer_id, t);
    }
    t.units.add(unitLabel(inv));
    t.invoices++;
    t.total += inv.balance;
    const d = inv.days_overdue;
    t[d <= 30 ? 'b0_30' : d <= 60 ? 'b31_60' : d <= 90 ? 'b61_90' : 'b90'] += inv.balance;
  }
  const lastReminder = db.prepare(`SELECT MAX(created_at) t FROM sms_messages WHERE customer_id = ? AND status != 'Failed'`);
  const tenants = [...byCustomer.values()]
    .map((t) => ({ ...t, units: [...t.units].join(', '), total: Math.round(t.total * 100) / 100, last_reminder: lastReminder.get(t.customer_id).t }))
    .sort((a, b) => b.total - a.total);
  const sum = (k) => Math.round(tenants.reduce((s, t) => s + t[k], 0) * 100) / 100;
  return {
    today,
    totals: { total: sum('total'), tenants: tenants.length, b0_30: sum('b0_30'), b31_60: sum('b31_60'), b61_90: sum('b61_90'), b90: sum('b90') },
    tenants,
  };
}

// ---------------------------------------------------------------- Scheduled jobs

/**
 * Send automatic reminders:
 *  - "due soon": once per invoice, within `reminder_days_before` days of the due date
 *  - "arrears": one SMS per tenant with their total overdue balance, at most once every 7 days
 */
async function runReminders(db, today, transport) {
  const daysBefore = Math.min(Math.max(parseInt(getSetting(db, 'reminder_days_before', '3'), 10) || 0, 0), 14);
  const result = { due_soon: 0, arrears: 0 };

  if (daysBefore > 0) {
    const upcoming = db.prepare(`${invoiceSelect(today)}
      WHERE status IN ('Unpaid','Partially Paid') AND due_date >= ? AND due_date <= ?
        AND NOT EXISTS (SELECT 1 FROM sms_messages s WHERE s.invoice_id = inv.id AND s.kind = 'due_soon')`)
      .all(today, addDays(today, daysBefore));
    for (const inv of upcoming) {
      await sendSms(db, { customerId: inv.customer_id, invoiceId: inv.id, kind: 'due_soon', to: inv.customer_phone, message: invoiceMessage(db, inv, today) }, transport);
      result.due_soon++;
    }
  }

  const since = `${addDays(today, -SMS_DEDUPE_DAYS + 1)} 00:00:00`;
  const recent = db.prepare(`SELECT 1 FROM sms_messages WHERE customer_id = ? AND kind IN ('arrears','auto_arrears') AND created_at >= ?`);
  for (const t of arrears(db, today).tenants) {
    if (recent.get(t.customer_id, since)) continue;
    await sendSms(db, { customerId: t.customer_id, kind: 'auto_arrears', to: t.customer_phone, message: arrearsMessage(db, t.customer_name, t.total) }, transport);
    result.arrears++;
  }
  return result;
}

/** Hourly background job: create this month's rent invoices and send reminders (each if enabled in Settings). */
function startScheduler(db, { intervalMs = 60 * 60_000 } = {}) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const today = todayStr();
      if (getSetting(db, 'auto_invoice', 'on') === 'on') {
        const r = generateRentInvoices(db, today.slice(0, 7));
        if (r.created) console.log(`[billing] created ${r.created} rent invoice(s) for ${r.period}`);
      }
      if (getSetting(db, 'auto_reminders', 'off') === 'on') {
        const r = await runReminders(db, today);
        if (r.due_soon || r.arrears) console.log(`[billing] reminders: ${r.due_soon} due soon, ${r.arrears} arrears`);
      }
    } catch (e) {
      console.error('[billing] scheduled job failed:', e);
    } finally {
      running = false;
    }
  };
  const first = setTimeout(tick, 3_000);
  const timer = setInterval(tick, intervalMs);
  return () => { clearTimeout(first); clearInterval(timer); };
}

module.exports = {
  todayStr, addDays, daysBetween, invoiceSelect, generateRentInvoices,
  normalizePhone, smsConfig, sendSms, invoiceMessage, arrearsMessage, arrears, runReminders, startScheduler, unitLabel,
};
