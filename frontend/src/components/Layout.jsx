import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../context/AuthContext';
import Icon from './Icon';

const NAV = [
  ['/admin', 'dashboard', 'Dashboard'],
  ['/admin/buildings', 'buildings', 'Buildings'],
  ['/admin/properties', 'properties', 'Properties'],
  ['/admin/customers', 'customers', 'Tenants'],
  ['/admin/leads', 'leads', 'Leads'],
  ['/admin/rentals', 'deals', 'Rentals'],
  ['/admin/maintenance', 'maintenance', 'Maintenance'],
  ['/admin/invoices', 'invoices', 'Invoices'],
  ['/admin/arrears', 'arrears', 'Arrears'],
  ['/admin/messages', 'messages', 'Messages'],
  ['/admin/reports', 'reports', 'Reports'],
  ['/admin/settings', 'settings', 'Settings'],
];

export function Brand({ dark = false }) {
  return (
    <div className={`flex flex-col items-center gap-1.5 text-center ${dark ? 'text-navy-900' : 'text-white'}`}>
      <Icon name="home" className="h-11 w-11" />
      <div>
        <strong className="block text-xl">Real Estate</strong>
        <span className="font-semibold">Management System</span>
      </div>
    </div>
  );
}

function Skyline() {
  return (
    <svg viewBox="0 0 200 160" className="mt-auto w-full px-2.5 text-slate-500 opacity-60" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M20 160V70h40v90M30 80h8M44 80h8M30 95h8M44 95h8M30 110h8M44 110h8M30 125h8M44 125h8" />
        <path d="M70 160V30l45-20v150M80 45h10M97 40h10M80 60h10M97 55h10M80 75h10M97 70h10M80 90h10M97 85h10M80 105h10M97 100h10" />
        <path d="M125 160V60h50v100M135 72h10M155 72h10M135 88h10M155 88h10M135 104h10M155 104h10M135 120h10M155 120h10" />
      </g>
    </svg>
  );
}

function BannerArt() {
  return (
    <svg viewBox="0 0 600 120" preserveAspectRatio="xMaxYMax slice" className="pointer-events-none absolute inset-0 hidden h-full w-full md:block" aria-hidden="true">
      <g fill="#fff" fillOpacity=".12">
        <rect x="20" y="40" width="70" height="80" /><rect x="100" y="15" width="55" height="105" />
        <rect x="165" y="55" width="90" height="65" /><rect x="420" y="30" width="60" height="90" /><rect x="490" y="50" width="95" height="70" />
      </g>
      <g fill="#fde68a" fillOpacity=".35">
        <rect x="30" y="52" width="14" height="10" /><rect x="60" y="52" width="14" height="10" /><rect x="110" y="28" width="12" height="10" />
        <rect x="132" y="72" width="12" height="10" /><rect x="180" y="68" width="22" height="12" /><rect x="215" y="68" width="22" height="12" />
        <rect x="432" y="44" width="14" height="10" /><rect x="455" y="66" width="14" height="10" /><rect x="505" y="64" width="24" height="12" />
      </g>
    </svg>
  );
}

export default function Layout() {
  const { user, settings, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setMenuOpen(false), [location.pathname]);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[220px_1fr]">
      {menuOpen && <div className="fixed inset-0 z-40 bg-slate-900/40 md:hidden" onClick={() => setMenuOpen(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col overflow-hidden bg-gradient-to-b from-navy-900 to-navy-800 transition-transform
        md:sticky md:top-0 md:h-screen md:w-auto md:translate-x-0 ${menuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'}`}>
        <div className="px-3 pb-4 pt-4"><Brand /></div>
        <nav className="flex flex-col gap-0.5 overflow-y-auto px-3 pb-4">
          <a href="/" target="_blank" rel="noopener" className="mb-2 flex items-center gap-3 rounded-lg border border-white/15 px-3.5 py-2 text-sm text-slate-300 hover:bg-white/10">
            <Icon name="home" className="h-4 w-4" />View public website
          </a>
          {NAV.map(([to, icon, label]) => (
            <NavLink key={to} to={to} end={to === '/admin'}
              className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3.5 py-2 text-[15px] ${isActive
                ? 'bg-blue-600 font-semibold text-white' : 'text-slate-200 hover:bg-white/10'}`}>
              <Icon name={icon} />{label}
            </NavLink>
          ))}
        </nav>
        <Skyline />
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="relative flex flex-wrap items-center gap-4 overflow-hidden bg-gradient-to-r from-[#0b2a5b] via-[#1e4b8f] to-[#93b4d9] px-4 py-4 text-white md:px-7 md:py-5">
          <BannerArt />
          <button className="relative rounded p-1 md:hidden" onClick={() => setMenuOpen((o) => !o)} aria-label="Menu">
            <Icon name="menu" className="h-6 w-6" />
          </button>
          <div className="relative">
            <h1 className="text-lg font-bold drop-shadow md:text-2xl">{settings.company_name || 'Real Estate Management System'}</h1>
            <p className="mt-1 text-sm opacity-90 md:text-base">Manage Properties, Tenants, Leads &amp; Rentals</p>
          </div>
          <div className="relative flex items-center gap-2.5 rounded-full bg-white/15 py-1.5 pl-3.5 pr-1.5 text-sm md:ml-auto">
            <span>{user.name}</span>
            <button className="btn btn-sm border-white/40 text-white hover:bg-white/10" onClick={logout}>Log out</button>
          </div>
        </header>
        <main className="p-4 md:px-7 md:pb-10 md:pt-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
