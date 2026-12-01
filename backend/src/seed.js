const fs = require('node:fs');
const { open, hashPassword, tx, DB_PATH } = require('./db');
const { syncPropertyStatus } = require('./app');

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

function seedSampleData(db) {
  if (db.prepare('SELECT COUNT(*) n FROM properties').get().n > 0) return false;
  tx(db, () => {
    const P = db.prepare(`INSERT INTO properties (title, type, location, rent, deposit, bathrooms, size_sqft, description)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    [
      ['Kileleshwa Bedsitter', 'Bedsitter', 'Kileleshwa, Nairobi', 15000, 15000, 1, 250, 'Self-contained bedsitter with tiled floors, near shops and matatu stage.'],
      ['Roysambu Studio Bedsitter', 'Bedsitter', 'Roysambu, Nairobi', 9500, 9500, 1, 220, 'Affordable bedsitter close to Thika Road, water and security included.'],
      ['Kilimani One Bedroom', 'One Bedroom', 'Kilimani, Nairobi', 35000, 35000, 1, 550, 'Modern one bedroom with balcony, lift and backup generator.'],
      ['South B One Bedroom', 'One Bedroom', 'South B, Nairobi', 22000, 22000, 1, 500, 'Quiet estate, ample parking, borehole water.'],
      ['Westlands Two Bedroom', 'Two Bedroom', 'Westlands, Nairobi', 65000, 130000, 2, 1050, 'Furnished two bedroom with gym, pool and 24h security.'],
      ['Nyali Two Bedroom', 'Two Bedroom', 'Nyali, Mombasa', 45000, 90000, 2, 950, 'Ocean breeze apartment, 5 minutes to the beach.'],
      ['Lavington Three Bedroom', 'Three Bedroom', 'Lavington, Nairobi', 120000, 240000, 3, 1800, 'Spacious three bedroom with DSQ and children\'s play area.'],
      ['Kisumu Milimani Three Bedroom', 'Three Bedroom', 'Milimani, Kisumu', 55000, 110000, 2, 1600, 'Leafy neighbourhood, lake view from the master bedroom.'],
      ['Moi Avenue Shop', 'Shop', 'CBD, Nairobi', 80000, 160000, 1, 400, 'Ground floor shop with high foot traffic.'],
      ['Thika Road Mall Shop', 'Shop', 'Kasarani, Nairobi', 60000, 120000, 1, 350, 'Shop space in busy mall, ideal for retail.'],
      ['Upper Hill Office Suite', 'Office', 'Upper Hill, Nairobi', 150000, 300000, 2, 2000, 'Open-plan office with fibre internet and parking.'],
      ['Karen Mansion', 'Mansion', 'Karen, Nairobi', 450000, 900000, 6, 7500, 'Five bedroom mansion on one acre with pool and staff quarters.'],
      ['Runda Mansion', 'Mansion', 'Runda, Nairobi', 380000, 760000, 5, 6200, 'Gated mansion with landscaped garden and cinema room.'],
    ].forEach((p) => P.run(...p));

    const C = db.prepare('INSERT INTO customers (name, email, phone, type, id_number) VALUES (?, ?, ?, ?, ?)');
    [
      ['Alice Wanjiku', 'alice@example.com', '0712 000 101', 'Tenant', '12345678'],
      ['Brian Otieno', 'brian.o@example.com', '0712 000 102', 'Tenant', '23456789'],
      ['Carol Achieng', 'carol@example.com', '0712 000 103', 'Tenant', '34567890'],
      ['David Kamau', 'david@example.com', '0712 000 104', 'Tenant', '45678901'],
      ['Esther Njeri', 'esther@example.com', '0712 000 105', 'Prospect', null],
      ['Francis Mwangi', 'francis@example.com', '0712 000 106', 'Landlord', '56789012'],
    ].forEach((c) => C.run(...c));

    const year = new Date().getFullYear();
    const L = db.prepare('INSERT INTO leases (property_id, customer_id, monthly_rent, deposit, start_date, end_date, status) VALUES (?, ?, ?, ?, ?, ?, ?)');
    [
      [3, 1, 35000, 35000, `${year}-01-01`, null, 'Active'],
      [5, 2, 65000, 130000, `${year}-03-01`, null, 'Active'],
      [9, 4, 80000, 160000, `${year}-02-01`, null, 'Active'],
      [7, 3, 120000, 240000, `${year}-06-01`, null, 'Active'],
      [1, 5, 15000, 15000, `${year}-01-01`, `${year}-05-31`, 'Ended'],
      [11, 6, 150000, 300000, `${year}-12-01`, null, 'Pending'],
    ].forEach((l) => L.run(...l));
    for (let id = 1; id <= 13; id++) syncPropertyStatus(db, id);

    const LD = db.prepare('INSERT INTO leads (name, email, phone, source, property_id, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?)');
    [
      ['Grace Mwangi', 'grace@example.com', '0722 000 201', 'Website', 4, 'New', 'Wants a viewing this weekend.'],
      ['Henry Kiprop', 'henry@example.com', '0722 000 202', 'Referral', 12, 'Contacted', 'Relocating from abroad in January.'],
      ['Irene Chebet', 'irene@example.com', '0722 000 203', 'Social Media', 10, 'Qualified', 'Opening a boutique.'],
      ['James Odhiambo', 'james@example.com', '0722 000 204', 'Walk-in', 2, 'Lost', 'Found a place closer to work.'],
      ['Kevin Mutua', 'kevin@example.com', '0722 000 205', 'Phone', 6, 'New', null],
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

module.exports = { ensureAdmin, seedSampleData };
