const fs = require('node:fs');
const { open, hashPassword, tx, DB_PATH } = require('./db');
const { syncPropertyStatus } = require('./app');
const billing = require('./billing');

const DEFAULT_ADMIN = {
  name: 'Administrator',
  email: process.env.ADMIN_EMAIL || 'admin@example.com',
  password: process.env.ADMIN_PASSWORD || 'admin12345',
};

function ensureAdmin(db) {
  if (db.prepare('SELECT COUNT(*) n FROM users').get().n > 0) return null;
  db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'admin')")
    .run(DEFAULT_ADMIN.name, DEFAULT_ADMIN.email, hashPassword(DEFAULT_ADMIN.password));
  return DEFAULT_ADMIN;
}

/** "YYYY-MM" for `k` months before the month of `today`. */
function monthsAgo(today, k) {
  const d = new Date(`${today.slice(0, 7)}-01T00:00:00`);
  d.setMonth(d.getMonth() - k);
  return billing.todayStr(d).slice(0, 7);
}

function seedSampleData(db, today = billing.todayStr()) {
  if (db.prepare('SELECT COUNT(*) n FROM properties').get().n > 0) return false;
  tx(db, () => {
    // ---- Buildings and their units
    const B = db.prepare('INSERT INTO buildings (name, location, description) VALUES (?, ?, ?)');
    const roysambu = B.run('Roysambu Heights', 'Roysambu, Nairobi', 'Five-storey block off Thika Road with borehole water, CCTV and a caretaker on site.').lastInsertRowid;
    const kilimani = B.run('Kilimani Court', 'Kilimani, Nairobi', 'Modern apartments with lift, backup generator, gym and secure parking.').lastInsertRowid;

    const U = db.prepare(`INSERT INTO properties (building_id, unit_number, title, type, location, rent, deposit, bathrooms, size_sqft)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const unit = (bId, bName, loc, no, type, rent, baths, size) =>
      U.run(bId, no, `${bName} ${no}`, type, loc, rent, rent, baths, size).lastInsertRowid;
    const ids = {};
    for (let n = 1; n <= 6; n++) ids[`A${n}`] = unit(roysambu, 'Roysambu Heights', 'Roysambu, Nairobi', `A${n}`, 'Bedsitter', 9500, 1, 220);
    for (let n = 1; n <= 4; n++) ids[`B${n}`] = unit(roysambu, 'Roysambu Heights', 'Roysambu, Nairobi', `B${n}`, 'One Bedroom', 18000, 1, 450);
    for (let n = 1; n <= 4; n++) ids[`K${n}`] = unit(kilimani, 'Kilimani Court', 'Kilimani, Nairobi', `${n}`, 'Two Bedroom', 65000, 2, 1050);
    for (let n = 5; n <= 6; n++) ids[`K${n}`] = unit(kilimani, 'Kilimani Court', 'Kilimani, Nairobi', `${n}`, 'Three Bedroom', 110000, 3, 1700);

    // ---- Standalone properties
    const P = db.prepare(`INSERT INTO properties (title, type, location, rent, deposit, bathrooms, size_sqft, description)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    const standalone = (...a) => P.run(...a).lastInsertRowid;
    ids.shop1 = standalone('Moi Avenue Shop', 'Shop', 'CBD, Nairobi', 80000, 160000, 1, 400, 'Ground floor shop with high foot traffic.');
    ids.shop2 = standalone('Thika Road Mall Shop', 'Shop', 'Kasarani, Nairobi', 60000, 120000, 1, 350, 'Shop space in busy mall, ideal for retail.');
    ids.office = standalone('Upper Hill Office Suite', 'Office', 'Upper Hill, Nairobi', 150000, 300000, 2, 2000, 'Open-plan office with fibre internet and parking.');
    ids.karen = standalone('Karen Mansion', 'Mansion', 'Karen, Nairobi', 450000, 900000, 6, 7500, 'Five bedroom mansion on one acre with pool and staff quarters.');
    ids.runda = standalone('Runda Mansion', 'Mansion', 'Runda, Nairobi', 380000, 760000, 5, 6200, 'Gated mansion with landscaped garden and cinema room.');
    ids.nyali = standalone('Nyali Two Bedroom', 'Two Bedroom', 'Nyali, Mombasa', 45000, 90000, 2, 950, 'Ocean breeze apartment, 5 minutes to the beach.');
    ids.kisumu = standalone('Milimani Three Bedroom', 'Three Bedroom', 'Milimani, Kisumu', 55000, 110000, 2, 1600, 'Leafy neighbourhood, lake view from the master bedroom.');

    // ---- People
    const C = db.prepare('INSERT INTO customers (name, email, phone, type, id_number) VALUES (?, ?, ?, ?, ?)');
    const cust = {};
    for (const [key, ...row] of [
      ['alice', 'Alice Wanjiku', 'alice@example.com', '0712 000 101', 'Tenant', '12345678'],
      ['brian', 'Brian Otieno', 'brian.o@example.com', '0712 000 102', 'Tenant', '23456789'],
      ['carol', 'Carol Achieng', 'carol@example.com', '0712 000 103', 'Tenant', '34567890'],
      ['david', 'David Kamau', 'david@example.com', '0712 000 104', 'Tenant', '45678901'],
      ['faith', 'Faith Wambui', 'faith@example.com', '0712 000 107', 'Tenant', '67890123'],
      ['george', 'George Kiplagat', 'george@example.com', '0712 000 108', 'Tenant', '78901234'],
      ['hellen', 'Hellen Atieno', 'hellen@example.com', '0712 000 109', 'Tenant', '89012345'],
      ['ian', 'Ian Mutiso', 'ian@example.com', '0712 000 110', 'Tenant', '90123456'],
      ['esther', 'Esther Njeri', 'esther@example.com', '0712 000 105', 'Prospect', null],
      ['francis', 'Francis Mwangi', 'francis@example.com', '0712 000 106', 'Landlord', '56789012'],
    ]) cust[key] = C.run(...row).lastInsertRowid;

    // ---- Tenancies: [unit, tenant, months ago it started, status, payment pattern]
    // Patterns: 'paid' = everything paid; 'behind1' = last month and this month unpaid;
    // 'partial' = this month half paid; 'behind2' = last two months and this month unpaid;
    // 'current' = this month unpaid; 'oldpartial' = first month only half paid.
    const L = db.prepare('INSERT INTO leases (property_id, customer_id, monthly_rent, deposit, start_date, end_date, status) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const rentOf = db.prepare('SELECT rent FROM properties WHERE id = ?');
    const plans = [
      ['A1', 'alice', 6, 'paid'], ['A2', 'brian', 4, 'behind1'], ['A4', 'carol', 3, 'partial'],
      ['B1', 'david', 5, 'behind2'], ['K1', 'faith', 8, 'paid'], ['K5', 'george', 2, 'current'],
      ['shop1', 'hellen', 7, 'oldpartial'],
    ];
    const leaseIds = [];
    for (const [u, c, ago, pattern] of plans) {
      const rent = rentOf.get(ids[u]).rent;
      const id = L.run(ids[u], cust[c], rent, rent, `${monthsAgo(today, ago)}-01`, null, 'Active').lastInsertRowid;
      leaseIds.push([id, pattern]);
    }
    L.run(ids.office, cust.ian, 150000, 300000, `${monthsAgo(today, -1)}-01`, null, 'Pending');
    // A former tenant who moved out after paying everything.
    leaseIds.push([L.run(ids.nyali, cust.esther, 45000, 90000, `${monthsAgo(today, 10)}-01`, `${monthsAgo(today, 4)}-28`, 'Ended').lastInsertRowid, 'paid']);
    for (const id of Object.values(ids)) syncPropertyStatus(db, id);

    // ---- Invoices for every month up to now, then payments following each pattern
    for (let k = 10; k >= 0; k--) billing.generateRentInvoices(db, monthsAgo(today, k));
    const invoicesOf = db.prepare("SELECT id, amount, due_date FROM invoices WHERE lease_id = ? ORDER BY period");
    const pay = db.prepare("INSERT INTO payments (invoice_id, amount, paid_on, method, reference) VALUES (?, ?, ?, ?, ?)");
    let ref = 0;
    const mpesaRef = () => `SK${(++ref * 7919 + 104729).toString(36).toUpperCase().padStart(8, '0')}`;
    for (const [leaseId, pattern] of leaseIds) {
      const inv = invoicesOf.all(leaseId);
      inv.forEach((iv, i) => {
        const last = inv.length - 1;
        let share = 1;
        if (pattern === 'behind1' && i >= last - 1) share = 0;
        if (pattern === 'partial' && i === last) share = 0.5;
        if (pattern === 'behind2' && i >= last - 2) share = 0;
        if (pattern === 'current' && i === last) share = 0;
        if (pattern === 'oldpartial' && i === 0) share = 0.5;
        const paidOn = billing.addDays(iv.due_date, -2) < today ? billing.addDays(iv.due_date, -2) : today;
        if (share > 0 && paidOn <= today) pay.run(iv.id, iv.amount * share, paidOn, i % 4 === 3 ? 'Bank' : 'M-Pesa', mpesaRef());
      });
    }

    // ---- Leads
    const LD = db.prepare('INSERT INTO leads (name, email, phone, source, property_id, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?)');
    [
      ['Grace Mwangi', 'grace@example.com', '0722 000 201', 'Website', ids.A3, 'New', 'Wants a viewing this weekend.'],
      ['Henry Kiprop', 'henry@example.com', '0722 000 202', 'Referral', ids.karen, 'Contacted', 'Relocating from abroad in January.'],
      ['Irene Chebet', 'irene@example.com', '0722 000 203', 'Social Media', ids.shop2, 'Qualified', 'Opening a boutique.'],
      ['James Odhiambo', 'james@example.com', '0722 000 204', 'Walk-in', ids.A5, 'Lost', 'Found a place closer to work.'],
      ['Kevin Mutua', 'kevin@example.com', '0722 000 205', 'Phone', ids.K2, 'New', null],
    ].forEach((l) => LD.run(...l));
  });
  return true;
}

if (require.main === module) {
  if (process.argv.includes('--reset')) {
    for (const f of [DB_PATH, `${DB_PATH}-wal`, `${DB_PATH}-shm`]) fs.rmSync(f, { force: true });
  }
  const db = open();
  const admin = ensureAdmin(db);
  const seeded = seedSampleData(db);
  console.log(seeded ? 'Sample data inserted.' : 'Data already present; nothing inserted.');
  if (admin) console.log(`Admin login: ${admin.email} / ${admin.password}`);
}

module.exports = { ensureAdmin, seedSampleData, monthsAgo };
