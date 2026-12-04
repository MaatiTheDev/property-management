/**
 * Maintenance requests: shared logic plus the staff API.
 * Every request has a category (Water, Electricity, Plumbing or Other); "Other" must say what it is.
 */
const express = require('express');
const { HttpError, validate } = require('./http');
const { MAINTENANCE_CATEGORIES, MAINTENANCE_PRIORITIES, MAINTENANCE_STATUSES, tx } = require('./db');
const billing = require('./billing');

const SELECT = `SELECT * FROM (
  SELECT m.*, printf('M%03d', m.id) AS code,
    CASE WHEN m.category = 'Other' THEN 'Other: ' || m.other_category ELSE m.category END AS category_label,
    c.name AS customer_name, c.phone AS customer_phone,
    p.title AS property_title, p.unit_number, p.building_id, b.name AS building_name,
    (SELECT COUNT(*) FROM maintenance_updates u WHERE u.request_id = m.id) AS update_count
  FROM maintenance_requests m
  JOIN customers c ON c.id = m.customer_id
  JOIN properties p ON p.id = m.property_id
  LEFT JOIN buildings b ON b.id = p.building_id
) mr`;

// Open and urgent first, then newest.
const ORDER = `ORDER BY CASE status WHEN 'Open' THEN 0 WHEN 'In Progress' THEN 1 WHEN 'Resolved' THEN 2 ELSE 3 END,
  CASE priority WHEN 'Urgent' THEN 0 WHEN 'Normal' THEN 1 ELSE 2 END, id DESC`;

/** Fields a tenant or staff member fills in when reporting an issue. */
const REPORT_FIELDS = {
  category: { kind: 'enum', values: MAINTENANCE_CATEGORIES, required: true },
  other_category: { kind: 'text' },
  title: { kind: 'text', required: true },
  description: { kind: 'text' },
  priority: { kind: 'enum', values: MAINTENANCE_PRIORITIES },
};

function checkCategory(data) {
  if (data.category === 'Other') {
    if (!data.other_category) throw new HttpError(400, 'Please specify the type of maintenance when choosing "Other"');
    if (data.other_category.length > 60) throw new HttpError(400, 'Maintenance type is too long (max 60 characters)');
  } else if (data.category) {
    data.other_category = null;
  }
  if (data.title && data.title.length > 120) throw new HttpError(400, 'Title is too long (max 120 characters)');
}

function getRequest(db, id, { forCustomer } = {}) {
  const row = db.prepare(`${SELECT} WHERE id = ?${forCustomer ? ' AND customer_id = ?' : ''}`)
    .get(...(forCustomer ? [id, forCustomer] : [id]));
  if (!row) return null;
  row.updates = db.prepare('SELECT * FROM maintenance_updates WHERE request_id = ? ORDER BY id').all(row.id);
  return row;
}

function addUpdate(db, requestId, { authorType, authorName, message = null, status = null }) {
  db.prepare('INSERT INTO maintenance_updates (request_id, author_type, author_name, message, status) VALUES (?, ?, ?, ?, ?)')
    .run(requestId, authorType, authorName ?? null, message, status);
  db.prepare("UPDATE maintenance_requests SET updated_at = datetime('now') WHERE id = ?").run(requestId);
}

/** Create a request for a tenancy. `lease` must already be checked to belong to the right tenant. */
function createRequest(db, lease, body, { reportedBy, authorName }) {
  const data = validate(db, { fields: REPORT_FIELDS }, body);
  checkCategory(data);
  return tx(db, () => {
    const id = db.prepare(`INSERT INTO maintenance_requests
      (customer_id, property_id, lease_id, category, other_category, title, description, priority, reported_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      lease.customer_id, lease.property_id, lease.id, data.category, data.other_category ?? null,
      data.title, data.description ?? null, data.priority ?? 'Normal', reportedBy,
    ).lastInsertRowid;
    addUpdate(db, id, { authorType: reportedBy, authorName, message: 'Request submitted', status: 'Open' });
    return id;
  });
}

function statusMessage(db, req) {
  const company = db.prepare("SELECT value FROM settings WHERE key = 'company_name'").get()?.value || '';
  const first = String(req.customer_name || '').trim().split(/\s+/)[0] || 'Tenant';
  const what = `${req.code} (${req.category_label}: ${req.title})`;
  const state = {
    'In Progress': `is now being worked on${req.assigned_to ? ` by ${req.assigned_to}` : ''}`,
    Resolved: 'has been resolved. Please let us know if the problem continues',
    Cancelled: 'has been cancelled',
    Open: 'has been reopened',
  }[req.status];
  return `Hello ${first}, your maintenance request ${what} ${state}. ${company}`.trim();
}

/** Staff routes, mounted at /api/maintenance behind staff auth. */
function staffRouter(db, { clock, smsTransport, adminOnly }) {
  const r = express.Router();

  r.get('/', (req, res) => {
    const where = [];
    const params = [];
    if (req.query.q) {
      where.push('(title LIKE ? OR customer_name LIKE ? OR property_title LIKE ? OR code LIKE ? OR other_category LIKE ?)');
      params.push(...Array(5).fill(`%${req.query.q}%`));
    }
    for (const f of ['status', 'category', 'priority', 'building_id', 'customer_id', 'property_id']) {
      if (req.query[f]) { where.push(`${f} = ?`); params.push(String(req.query[f])); }
    }
    if (req.query.open === '1') where.push("status IN ('Open','In Progress')");
    res.json(db.prepare(`${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ${ORDER} LIMIT 500`).all(...params));
  });

  r.get('/:id', (req, res) => {
    const row = getRequest(db, req.params.id);
    if (!row) throw new HttpError(404, 'Not found');
    res.json(row);
  });

  // Staff log a request on a tenant's behalf (e.g. reported by phone).
  r.post('/', (req, res) => {
    const leaseId = Number(req.body?.lease_id);
    const lease = db.prepare("SELECT * FROM leases WHERE id = ? AND status IN ('Active','Pending')").get(leaseId);
    if (!lease) throw new HttpError(400, 'Choose a current rental (tenant and unit)');
    const id = createRequest(db, lease, req.body || {}, { reportedBy: 'staff', authorName: req.user.name });
    res.status(201).json(getRequest(db, id));
  });

  r.put('/:id', async (req, res) => {
    const existing = getRequest(db, req.params.id);
    if (!existing) throw new HttpError(404, 'Not found');
    const body = req.body || {};
    const data = validate(db, {
      fields: {
        ...REPORT_FIELDS,
        category: { ...REPORT_FIELDS.category, required: false },
        title: { ...REPORT_FIELDS.title, required: false },
        status: { kind: 'enum', values: MAINTENANCE_STATUSES },
        assigned_to: { kind: 'text' },
        cost: { kind: 'number', min: 0 },
      },
    }, body, { partial: true });
    if (data.category && data.category !== 'Other') data.other_category = null;
    checkCategory({ ...existing, ...data });
    if ('title' in data && !data.title) throw new HttpError(400, 'title is required');
    const comment = body.comment ? String(body.comment).trim().slice(0, 2000) : null;
    const statusChanged = data.status && data.status !== existing.status;
    if (statusChanged) data.resolved_at = data.status === 'Resolved' ? clock() : null;

    tx(db, () => {
      const cols = Object.keys(data);
      if (cols.length) {
        db.prepare(`UPDATE maintenance_requests SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`)
          .run(...cols.map((c) => data[c]), existing.id);
      }
      const notes = [];
      if (data.assigned_to !== undefined && data.assigned_to !== existing.assigned_to && data.assigned_to) notes.push(`Assigned to ${data.assigned_to}`);
      if (data.priority && data.priority !== existing.priority) notes.push(`Priority set to ${data.priority}`);
      if (statusChanged || comment || notes.length) {
        addUpdate(db, existing.id, {
          authorType: 'staff', authorName: req.user.name,
          message: [comment, ...notes].filter(Boolean).join('. ') || null,
          status: statusChanged ? data.status : null,
        });
      }
    });

    const updated = getRequest(db, existing.id);
    let sms = null;
    if (statusChanged && body.notify !== false) {
      sms = await billing.sendSms(db, {
        customerId: updated.customer_id, kind: 'maintenance', to: updated.customer_phone, message: statusMessage(db, updated),
      }, smsTransport);
    }
    res.json({ ...updated, sms });
  });

  r.post('/:id/comments', (req, res) => {
    const existing = getRequest(db, req.params.id);
    if (!existing) throw new HttpError(404, 'Not found');
    const message = String(req.body?.message || '').trim();
    if (!message) throw new HttpError(400, 'Write a comment first');
    addUpdate(db, existing.id, { authorType: 'staff', authorName: req.user.name, message: message.slice(0, 2000) });
    res.status(201).json(getRequest(db, existing.id));
  });

  // Bill the repair cost to the tenant as a "Repair" invoice.
  r.post('/:id/charge', (req, res) => {
    const m = getRequest(db, req.params.id);
    if (!m) throw new HttpError(404, 'Not found');
    if (m.invoice_id) throw new HttpError(409, 'This repair has already been charged to the tenant');
    if (!(m.cost > 0)) throw new HttpError(400, 'Enter the repair cost first');
    if (!m.lease_id) throw new HttpError(400, 'This request is not linked to a rental');
    const today = clock();
    tx(db, () => {
      const invoiceId = db.prepare(`INSERT INTO invoices (lease_id, kind, period, description, amount, due_date)
        VALUES (?, 'Repair', ?, ?, ?, ?)`).run(m.lease_id, today.slice(0, 7), `Repair ${m.code}: ${m.title}`, m.cost, billing.addDays(today, 7)).lastInsertRowid;
      db.prepare('UPDATE maintenance_requests SET invoice_id = ? WHERE id = ?').run(invoiceId, m.id);
      addUpdate(db, m.id, { authorType: 'staff', authorName: req.user.name, message: `Repair cost charged to tenant (INV${String(invoiceId).padStart(4, '0')})` });
    });
    res.status(201).json(getRequest(db, m.id));
  });

  r.delete('/:id', adminOnly, (req, res) => {
    const info = db.prepare('DELETE FROM maintenance_requests WHERE id = ?').run(req.params.id);
    if (!info.changes) throw new HttpError(404, 'Not found');
    res.status(204).end();
  });

  return r;
}

module.exports = { SELECT, ORDER, getRequest, addUpdate, createRequest, statusMessage, staffRouter };
