import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { formatNumber } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { PROPERTY_STATUSES, STATUS_COLORS, TYPE_COLORS } from '../lib/constants';
import StatCard, { StatGrid } from '../components/StatCard';
import { BarChart, DonutChart } from '../components/Charts';
import Badge from '../components/Badge';
import { ErrorText, Loading } from '../components/PageTitle';
import { CategoryTag } from '../components/MaintenanceTimeline';
import { unitLabel } from '../lib/format';

export default function Dashboard() {
  const { money } = useAuth();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/dashboard').then(setD, (e) => setError(e.message)); }, []);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!d) return <Loading />;
  const statusCount = Object.fromEntries(d.by_status.map((s) => [s.status, s.count]));

  return (
    <>
      <StatGrid>
        <StatCard color="blue" icon="properties" label={`Occupancy (${d.totals.rented}/${d.totals.properties} units)`} value={`${d.totals.occupancy}%`} />
        <StatCard color="purple" icon="money" label="Monthly Rent (active)" value={money(d.totals.monthly_income)} />
        <StatCard color="green" icon="invoices" label={`Collected this month of ${money(d.totals.invoiced_this_month)}`} value={money(d.totals.collected_this_month)} />
        <StatCard color="orange" icon="arrears" label={`Arrears (${d.totals.tenants_in_arrears} tenant${d.totals.tenants_in_arrears === 1 ? '' : 's'})`} value={money(d.totals.arrears)} />
      </StatGrid>

      <div className="mb-5 grid gap-5 xl:grid-cols-[1.3fr_1fr]">
        <section className="panel">
          <h2 className="mb-3.5 text-lg font-bold">Properties by Category</h2>
          <BarChart items={d.by_type.map((t) => ({ label: t.type.replace(' Bedroom', ' Bed'), value: t.count, color: TYPE_COLORS[t.type] }))} />
        </section>
        <section className="panel">
          <h2 className="mb-3.5 text-lg font-bold">Property Status</h2>
          <DonutChart centerLabel="Properties"
            items={PROPERTY_STATUSES.map((s) => ({ label: s, value: statusCount[s] || 0, color: STATUS_COLORS[s] }))} />
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
      <section className="panel">
        <div className="mb-3.5 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Recent Properties</h2>
          <Link to="/admin/properties?new=1" className="btn btn-primary btn-sm">+ Add Property</Link>
        </div>
        {d.recent_properties.length ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead><tr>
                <th className="th">ID</th><th className="th">Property / Unit</th><th className="th">Type</th>
                <th className="th text-right">Rent / month</th><th className="th">Status</th>
              </tr></thead>
              <tbody>
                {d.recent_properties.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="td">{p.code}</td><td className="td">{p.title}</td><td className="td">{p.type}</td>
                    <td className="td whitespace-nowrap text-right tabular-nums">{money(p.rent)}</td>
                    <td className="td"><Badge value={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="py-7 text-center text-slate-500">No properties yet</p>}
      </section>

      <section className="panel">
        <div className="mb-3.5 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Top Arrears</h2>
          <Link to="/admin/arrears" className="btn btn-ghost btn-sm">View all</Link>
        </div>
        {d.top_arrears.length ? (
          <ul className="divide-y divide-slate-100">
            {d.top_arrears.map((t) => (
              <li key={t.customer_id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="truncate font-semibold">{t.customer_name}</div>
                  <div className="truncate text-xs text-slate-500">{t.units} &middot; {t.days_overdue} days overdue</div>
                </div>
                <span className="whitespace-nowrap font-semibold tabular-nums text-red-600">{money(t.total)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="py-7 text-center text-slate-500">No overdue rent. Everyone is up to date.</p>}
      </section>
      </div>

      <section className="panel mt-5">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Open Maintenance
            <span className="ml-2 text-sm font-normal text-slate-500">{d.maintenance.open} open{d.maintenance.urgent ? `, ${d.maintenance.urgent} urgent` : ''}</span>
          </h2>
          <Link to="/admin/maintenance" className="btn btn-ghost btn-sm">View all</Link>
        </div>
        {d.maintenance.recent.length ? (
          <ul className="divide-y divide-slate-100">
            {d.maintenance.recent.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><CategoryTag category={m.category} label={m.category_label} />
                    <span className="font-semibold">{m.title}</span></div>
                  <div className="text-xs text-slate-500">{m.code} &middot; {unitLabel(m)} &middot; {m.customer_name}</div>
                </div>
                <div className="flex gap-1.5"><Badge value={m.priority} /><Badge value={m.status} /></div>
              </li>
            ))}
          </ul>
        ) : <p className="py-5 text-center text-slate-500">No open maintenance requests.</p>}
      </section>
    </>
  );
}
