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
        <StatCard color="blue" icon="properties" label="Total Properties" value={formatNumber(d.totals.properties)} />
        <StatCard color="green" icon="customers" label="Active Tenants" value={formatNumber(d.totals.tenants)} />
        <StatCard color="orange" icon="deals" label="Occupancy" value={`${d.totals.occupancy}% (${d.totals.rented}/${d.totals.properties})`} />
        <StatCard color="purple" icon="money" label="Monthly Rent Income" value={money(d.totals.monthly_income)} />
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

      <section className="panel">
        <div className="mb-3.5 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Recent Properties</h2>
          <Link to="/admin/properties?new=1" className="btn btn-primary btn-sm">+ Add Property</Link>
        </div>
        {d.recent_properties.length ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead><tr>
                <th className="th">ID</th><th className="th">Title</th><th className="th">Type</th>
                <th className="th">Location</th><th className="th text-right">Rent / month</th><th className="th">Status</th>
              </tr></thead>
              <tbody>
                {d.recent_properties.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="td">{p.code}</td><td className="td">{p.title}</td><td className="td">{p.type}</td>
                    <td className="td">{p.location}</td>
                    <td className="td whitespace-nowrap text-right tabular-nums">{money(p.rent)}</td>
                    <td className="td"><Badge value={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="py-7 text-center text-slate-500">No properties yet</p>}
      </section>
    </>
  );
}
