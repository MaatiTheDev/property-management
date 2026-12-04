/** Shared HTTP helpers: error type, input validation and rate limiting. */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Validate a request body against field definitions.
 * kind: text | email | number | int | enum | date | ref
 */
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

module.exports = { HttpError, validate, rateLimiter };
