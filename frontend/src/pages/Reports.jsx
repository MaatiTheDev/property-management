import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { formatNumber } from '../lib/format';
import { LEAD_STATUSES } from '../lib/constants';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import PageTitle, { Loading } from '../components/PageTitle';
import StatCard, { StatGrid } from '../components/StatCard';
import { BarChart, GroupedBarChart } from '../components/Charts';

const FUNNEL_COLORS = ['#3b82f6', '#f59e0b', '#a855f7', '#22c55e', '#94a3b8'];

export default function Reports() {
  const { money } = useAuth();
  const toast = useToast();
  const year = new Date().getFullYear();
  const [range, setRange] = useState({ from: `${year}-01-01`, to: `${year}-12-31` });
  const [data, setData] = useState(null);

  const load = useCallback(async (r) => {
    try {
      setData(await api(`/reports?from=${encodeURIComponent(r.from)}&to=${encodeURIComponent(r.to)}`));
    } catch (e) {
      toast(e.message, true);
    }
  }, [toast]);

  useEffect(() => { load(range); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function exportCsv() {
    if (!data) return;
    const lines = [['Month', 'Expected rent', 'Invoiced', 'Collected'], ...data.monthly.map((m) => [m.month, m.rent, m.invoiced, m.collected])];
    const blob = new Blob([lines.map((l) => l.join(',')).join('\n')], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `rent_${data.from}_${data.to}.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const totalUnits = data?.occupancy_by_type.reduce((s, r) => s + r.total, 0) || 0;
  const rentedUnits = data?.occupancy_by_type.reduce((s, r) => s + r.rented, 0) || 0;

  return (
    <>
      <PageTitle title="Reports">
        <form className="flex flex-wrap items-center gap-2.5" onSubmit={(e) => { e.preventDefault(); load(range); }}>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">From
            <input type="date" className="input w-auto" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">To
            <input type="date" className="input w-auto" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          </label>
          <button className="btn btn-primary">Apply</button>
          <button type="button" className="btn btn-ghost" onClick={exportCsv}>Export CSV</button>
        </form>
      </PageTitle>

      {!data ? <Loading /> : (
        <>
          <StatGrid>
            <StatCard color="purple" icon="invoices" label="Invoiced (period)" value={money(data.total_invoiced)} />
            <StatCard color="blue" icon="money" label={`Collected (${data.total_invoiced ? Math.round((data.total_collected / data.total_invoiced) * 100) : 0}% of invoiced)`} value={money(data.total_collected)} />
            <StatCard color="orange" icon="properties" label="Occupancy Now" value={`${totalUnits ? Math.round((rentedUnits / totalUnits) * 100) : 0}%`} />
            <StatCard color="green" icon="deals" label="Tenancies Started" value={formatNumber(data.leases_started)} />
          </StatGrid>

          <section className="panel mb-5">
            <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-bold">Expected, Invoiced and Collected</h2>
              <p className="text-xs text-slate-500">Expected is based on tenancies in force; collected is payments recorded.{data.months_capped && ' Limited to 60 months.'}</p>
            </div>
            <GroupedBarChart rows={data.monthly} format={money} series={[
              { key: 'rent', label: 'Expected', color: '#cbd5e1' },
              { key: 'invoiced', label: 'Invoiced', color: '#3b82f6' },
              { key: 'collected', label: 'Collected', color: '#22c55e' },
            ]} />
          </section>

          <div className="grid gap-5 xl:grid-cols-3">
            <section className="panel">
              <h2 className="mb-3.5 text-lg font-bold">Rent by Category</h2>
              {data.by_property_type.length ? (
                <table className="w-full border-collapse text-sm">
                  <thead><tr><th className="th">Category</th><th className="th text-right">Tenancies</th><th className="th text-right">Rent</th></tr></thead>
                  <tbody>
                    {data.by_property_type.map((r) => (
                      <tr key={r.type}><td className="td">{r.type}</td>
                        <td className="td text-right tabular-nums">{formatNumber(r.leases)}</td>
                        <td className="td text-right tabular-nums">{money(r.total)}</td></tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="py-7 text-center text-slate-500">No data</p>}
            </section>
            <section className="panel">
              <h2 className="mb-3.5 text-lg font-bold">Occupancy by Category</h2>
              <table className="w-full border-collapse text-sm">
                <thead><tr><th className="th">Category</th><th className="th text-right">Rented</th><th className="th text-right">Rate</th></tr></thead>
                <tbody>
                  {data.occupancy_by_type.map((r) => (
                    <tr key={r.type}><td className="td">{r.type}</td>
                      <td className="td text-right tabular-nums">{r.rented} / {r.total}</td>
                      <td className="td text-right tabular-nums">{Math.round((r.rented / r.total) * 100)}%</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="panel">
              <h2 className="mb-3.5 text-lg font-bold">Lead Funnel</h2>
              <BarChart items={LEAD_STATUSES.map((s, i) => ({
                label: s, value: data.lead_funnel.find((l) => l.status === s)?.count || 0, color: FUNNEL_COLORS[i],
              }))} />
            </section>
          </div>
        </>
      )}
    </>
  );
}
