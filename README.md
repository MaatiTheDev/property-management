# Property Management System

A rental property management system: a **public website** that showcases available properties, and a **staff admin** for managing properties, tenants, leads and rentals, with a dashboard and reports. Properties are for rent only.

The project is split into two independent apps:

```
property-management/
├── backend/    REST API (Node.js + Express + SQLite)      → http://localhost:4000/api
├── frontend/   Web interface (React + Tailwind CSS, Vite)   → http://localhost:5173
├── run-all.js  starts both together for local development
└── package.json
```

They talk over HTTP only, so each can be deployed on its own server or domain.

## Quick start

Requires **Node.js 22.13+** (for the built-in `node:sqlite`).

```bash
npm run install:all   # installs backend and frontend dependencies
npm start             # starts both
```

- Public website: http://localhost:5173
- Staff admin: http://localhost:5173/admin (or click **Staff Login** on the website)

On first run an admin account and sample data are created:

- **Email:** `admin@example.com`
- **Password:** `admin12345`

**Change this password in Settings** before using the system for real.

### Running them separately

```bash
# terminal 1
cd backend && npm install && npm start     # API on :4000

# terminal 2
cd frontend && npm install && npm start   # UI on :5173
```

## Features

**Property categories:** Bedsitter, One Bedroom, Two Bedroom, Three Bedroom, Shop, Office, Mansion.

| Area | What it does |
|---|---|
| **Public website** (`/`) | Available properties scroll from left to right (pausing on hover), filterable by category. Cards show only the property image and category (no prices). Clicking a card opens an **Enquire** form, which is added to Leads with source *Website*. |
| **Dashboard** | Occupancy, monthly rent, rent collected this month, total arrears, properties by category, status chart, recent properties, top arrears |
| **Buildings** | Group units under a building (e.g. *Roysambu Heights*). **Add units** creates many at once (prefix A, 20 units → A1–A20). Shows units, occupied, vacant, occupancy %, monthly rent and arrears per building. |
| **Properties** | Standalone properties or units in a building (title and location are filled in from the building), monthly rent and deposit, **photo upload** (JPEG/PNG/WebP, max 5 MB), search, filter by status/category/building |
| **Tenants** | Tenants, prospects and landlords, with ID number and number of active rentals |
| **Leads** | Enquiries by source and status; **Convert** a lead into a tenant in one click |
| **Rentals** | Tenancies with monthly rent, deposit, start/end date. Property status updates automatically: *Pending* → **Reserved**, *Active* → **Rented**, *Ended/Cancelled* → **Available**. A property can't have two pending/active rentals at once. Quick **Activate** and **End tenancy** buttons. |
| **Invoices** | A rent invoice is created automatically each month for every active rental (due on the day set in Settings). **Add Charge** for water, electricity, service charge or repairs. **Pay** records M-Pesa/cash/bank payments with reference (duplicate M-Pesa codes and overpayments are rejected). Status is *Unpaid*, *Partially Paid*, *Overdue* or *Paid*. Ending a tenancy removes unpaid rent invoices for months after move-out. |
| **Arrears** | Overdue balance per tenant with ageing (1–30, 31–60, 61–90, 90+ days), last reminder date, and **Remind** / **Remind all** by SMS |
| **Messages** | Log of every SMS reminder with its status (*Sent*, *Logged*, *Failed*) |
| **Reports** | Expected vs invoiced vs collected per month, collection rate, rent by category, occupancy by category, lead funnel, CSV export |
| **Settings** | Company name, currency (KES by default), rent due day, automatic invoicing and automatic SMS reminders, change password, manage users (admin / agent roles) |

### SMS reminders (Africa's Talking)

SMS works out of the box in *record-only* mode: reminders are written to **Messages** but not delivered. To send real SMS:

1. Create an account at [africastalking.com](https://africastalking.com) and get an API key (use the **sandbox** to test for free).
2. Copy `backend/.env.example` to `backend/.env` and fill in `AT_USERNAME`, `AT_API_KEY` and, if you have one, `AT_SENDER_ID`.
3. Restart the backend. Settings will show *Connected to Africa's Talking*.

With **automatic reminders** on, the backend checks every hour: each tenant gets one "rent due soon" SMS a few days before the due date, and tenants with overdue balances get one reminder at most every 7 days. Phone numbers like `0712 345 678` are converted to `+254712345678`.

---

## Backend (`backend/`)

Express 5 API using the SQLite database built into Node. Passwords are scrypt-hashed; sessions are bearer tokens (7 days); login attempts and public enquiries are rate-limited; users are `admin` or `agent`. Uploaded photos are checked by their file contents, not just their extension.

**Upgrading:** databases from the rentals version (v2) are upgraded in place on start; existing data is kept. Run `npm run seed` if you want to replace your data with the sample buildings, invoices and payments.

**Upgrading from the earlier sales + rentals version:** on first start the old database is moved to `data/property.db.v1-backup-<date>` and a new one is created, because sales data has no equivalent in the rental-only system.

| Command | Description |
|---|---|
| `npm start` | Start the API |
| `npm run dev` | Start with auto-restart on file changes |
| `npm run seed` | **Wipe** the database and reload sample data |
| `npm test` | Run the API tests |

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | HTTP port |
| `CORS_ORIGIN` | `http://localhost:5173` | Frontend origin(s) allowed to call the API, comma-separated (`*` = any) |
| `DB_PATH` | `data/property.db` | SQLite database file |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `admin@example.com` / `admin12345` | First admin account (only used when no users exist) |
| `SEED` | `true` | Set to `false` to start without sample properties/tenants |
| `UPLOAD_DIR` | `uploads/` | Where property photos are stored (served publicly at `/uploads/...`) |
| `TZ` | system | Time zone for due dates, e.g. `Africa/Nairobi` |
| `AT_USERNAME` / `AT_API_KEY` / `AT_SENDER_ID` | empty | Africa's Talking SMS credentials (empty = record-only) |

Settings are read from `backend/.env` if it exists (see `.env.example`).

```
backend/src/
  index.js   entry point (reads env vars, starts server)
  app.js     Express app: CORS, auth, CRUD routes, invoices, payments, dashboard, reports, settings
  billing.js invoice generation, arrears, SMS sending and the hourly reminder job
  db.js      SQLite schema & password hashing
  seed.js    admin account & sample data
backend/test/api.test.js
```

### API

All endpoints except `/api/health`, `/api/public/*` and login need `Authorization: Bearer <token>`.

- `GET /api/health`
- Public: `GET /api/public/info`, `GET /api/public/properties?type=`, `POST /api/public/enquiries`
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/password`
- `GET|POST /api/{buildings|properties|customers|leads|leases}` (supports `?q=` search and filters such as `?status=`)
- `GET|PUT|DELETE /api/{resource}/:id`
- `POST /api/buildings/:id/units` `{prefix, start, count, type, rent, deposit}` creates units in bulk
- `GET|POST /api/invoices`, `GET|PUT|DELETE /api/invoices/:id`, `POST /api/invoices/generate {period}`
- `POST /api/invoices/:id/payments`, `DELETE /api/payments/:id` (admin), `POST /api/invoices/:id/remind`
- `GET /api/arrears`, `POST /api/arrears/:customerId/remind`, `POST /api/arrears/remind-all`, `GET /api/messages`
- `POST|DELETE /api/properties/:id/photo` (POST body is the raw image with `Content-Type: image/jpeg|png|webp`)
- `POST /api/leads/:id/convert`
- `GET /api/dashboard`, `GET /api/reports?from=YYYY-MM-DD&to=YYYY-MM-DD`
- `GET|PUT /api/settings`, `GET|POST|DELETE /api/users` (admin only)

---

## Frontend (`frontend/`)

React 19 single-page app styled with Tailwind CSS 4, built with Vite. Routing uses React Router; charts are drawn as plain SVG React components (no chart library).

| Command | Description |
|---|---|
| `npm start` / `npm run dev` | Dev server with hot reload on http://localhost:5173 |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build locally |

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_URL` | `http://localhost:4000/api` | Backend API address (copy `.env.example` to `.env` to change it) |

`VITE_API_URL` is baked in at build time, so set it before running `npm run build`.

**Deploying:** run `npm run build` and upload the contents of `dist/` to any static host (Nginx, Apache, Netlify, Vercel, cPanel, ...). Configure the host to send unknown paths to `index.html` so links like `/properties` work on refresh. Then set the backend's `CORS_ORIGIN` to the frontend's address, e.g. `CORS_ORIGIN=https://app.example.com`.

```
frontend/src/
  main.jsx            entry: router, auth and toast providers
  App.jsx             routes: / (public), /login, /admin/* (staff only)
  index.css           Tailwind import, theme colours, shared component classes
  lib/                api client, formatters, constants
  context/            AuthContext (user, settings, login/logout), ToastContext
  components/         Layout (sidebar + banner), ResourcePage (list/add/edit/delete),
                      Modal/FormModal/ConfirmModal, Charts, StatCard, Badge, Icon,
                      PropertyImage (photo or category illustration)
  pages/              Landing (public website), Login, Dashboard, Buildings, Properties, Customers (Tenants),
                      Leads, Rentals, Invoices, Arrears, Messages, Reports, Settings
```
