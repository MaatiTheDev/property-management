import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, Route, Routes } from 'react-router';
import { TenantAuthProvider, useTenant } from '../../context/TenantAuthContext';
import Icon from '../../components/Icon';
import TenantHome from './TenantHome';
import TenantInvoices from './TenantInvoices';
import TenantMaintenance from './TenantMaintenance';
import TenantAccount, { PasswordForm } from './TenantAccount';

export default function TenantApp() {
  return (
    <TenantAuthProvider>
      <TenantRoutes />
    </TenantAuthProvider>
  );
}

function TenantRoutes() {
  const { me, ready } = useTenant();
  useEffect(() => { document.title = me ? `${me.company_name} - Tenant Portal` : 'Tenant Portal'; }, [me]);
  if (!ready) return null;
  if (!me) {
    return (
      <Routes>
        <Route path="login" element={<TenantLogin />} />
        <Route path="*" element={<Navigate to="/tenant/login" replace />} />
      </Routes>
    );
  }
  if (me.must_change_password) return <FirstPassword />;
  return (
    <Routes>
      <Route element={<TenantLayout />}>
        <Route index element={<TenantHome />} />
        <Route path="invoices" element={<TenantInvoices />} />
        <Route path="maintenance" element={<TenantMaintenance />} />
        <Route path="account" element={<TenantAccount />} />
      </Route>
      <Route path="*" element={<Navigate to="/tenant" replace />} />
    </Routes>
  );
}

function Shell({ children }) {
  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-navy-900 to-[#1e4b8f] p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-7 shadow-2xl">{children}</div>
    </div>
  );
}

function TenantLogin() {
  const { login } = useTenant();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await login(fd.get('login'), fd.get('password'));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Shell>
      <form onSubmit={submit} className="grid gap-4">
        <div className="text-center text-navy-900">
          <Icon name="user" className="mx-auto h-11 w-11" />
          <h1 className="mt-2 text-xl font-bold">Tenant Portal</h1>
          <p className="text-sm text-slate-500">View your rent, payments and maintenance requests</p>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">
          Phone number or email
          <input name="login" required autoComplete="username" autoFocus inputMode="email" placeholder="e.g. 0712 345 678" className="input" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">
          Password<input name="password" type="password" required autoComplete="current-password" className="input" />
        </label>
        <p role="alert" className="min-h-5 text-sm text-red-600">{error}</p>
        <button className="btn btn-primary w-full py-2.5" disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button>
        <p className="text-center text-xs text-slate-500">No account or forgot your password? Contact the management office.</p>
        <Link to="/" className="text-center text-sm text-slate-500 hover:text-blue-600">&larr; Back to website</Link>
      </form>
    </Shell>
  );
}

function FirstPassword() {
  const { me, refresh, logout } = useTenant();
  return (
    <Shell>
      <h1 className="text-xl font-bold">Welcome, {me.name.split(' ')[0]}</h1>
      <p className="mb-4 mt-1 text-sm text-slate-600">Please replace your temporary password with one only you know.</p>
      <PasswordForm onDone={refresh} currentLabel="Temporary password" />
      <button type="button" className="mt-3 w-full text-center text-sm text-slate-500 hover:text-blue-600" onClick={logout}>Log out</button>
    </Shell>
  );
}

const TABS = [
  ['/tenant', 'dashboard', 'Home'],
  ['/tenant/invoices', 'invoices', 'Invoices'],
  ['/tenant/maintenance', 'maintenance', 'Maintenance'],
  ['/tenant/account', 'user', 'Account'],
];

function TenantLayout() {
  const { me, logout } = useTenant();
  return (
    <div className="min-h-screen bg-slate-100 pb-20 md:pb-8">
      <header className="bg-gradient-to-r from-navy-900 to-[#1e4b8f] text-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-4">
          <div className="min-w-0">
            <p className="truncate text-xs text-blue-200">{me.company_name}</p>
            <p className="truncate text-lg font-bold">Hello, {me.name.split(' ')[0]}</p>
          </div>
          <button className="btn btn-sm border-white/40 text-white hover:bg-white/10" onClick={logout}>Log out</button>
        </div>
        <nav className="mx-auto hidden max-w-4xl gap-1 px-4 md:flex">
          {TABS.map(([to, icon, label]) => (
            <NavLink key={to} to={to} end={to === '/tenant'}
              className={({ isActive }) => `flex items-center gap-2 rounded-t-lg px-4 py-2.5 text-sm font-semibold ${isActive ? 'bg-slate-100 text-navy-900' : 'text-blue-100 hover:bg-white/10'}`}>
              <Icon name={icon} className="h-4 w-4" />{label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-4xl p-4">
        <Outlet />
      </main>
      {/* Bottom tab bar on phones */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white md:hidden">
        {TABS.map(([to, icon, label]) => (
          <NavLink key={to} to={to} end={to === '/tenant'}
            className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-xs font-semibold ${isActive ? 'text-blue-600' : 'text-slate-500'}`}>
            <Icon name={icon} className="h-5 w-5" />{label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

