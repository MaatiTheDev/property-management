import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTenant } from '../../context/TenantAuthContext';
import { formatDate, formatPeriod } from '../../lib/format';
import Badge from '../../components/Badge';
import { ErrorText, Loading } from '../../components/PageTitle';

export function useSummary() {
  const { api } = useTenant();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = () => api('/tenant/summary').then(setData, (e) => setError(e.message));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, reload: load };
}

function Tile({ label, value, tone = 'slate', sub }) {
  const tones = { slate: 'bg-white', red: 'bg-red-50 ring-red-200', green: 'bg-green-50 ring-green-200', blue: 'bg-blue-50 ring-blue-200' };
  return (
    <div className={`rounded-xl p-4 shadow-sm ring-1 ring-slate-900/5 ${tones[tone]}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

export default function TenantHome() {
  const { money } = useTenant();
  const { data, error } = useSummary();
  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Loading />;
  const current = data.leases.filter((l) => l.status !== 'Ended');

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Balance due" value={money(data.balance)} tone={data.balance > 0 ? 'blue' : 'green'} sub={data.balance > 0 ? null : 'You are fully paid up'} />
        <Tile label="Overdue" value={money(data.overdue)} tone={data.overdue > 0 ? 'red' : 'slate'} sub={data.overdue > 0 ? 'Please pay as soon as possible' : 'Nothing overdue'} />
        <Tile label="Next payment" value={data.next_due ? money(data.next_due.amount) : '-'} sub={data.next_due ? `Due ${formatDate(data.next_due.due_date)}` : 'No upcoming payments'} />
        <Tile label="Open requests" value={data.open_requests} sub="Maintenance in progress" />
      </div>

      <section className="panel">
        <h2 className="mb-3 text-lg font-bold">Your home</h2>
        {!current.length ? <p className="text-slate-500">You have no current rental.</p> : current.map((l) => (
          <div key={l.id} className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 py-2 last:border-0">
            <div>
              <p className="font-semibold">{l.unit} <Badge value={l.status} /></p>
              <p className="text-sm text-slate-500">{l.property_type} &middot; {l.location}</p>
              <p className="text-sm text-slate-500">Since {formatDate(l.start_date)}{l.end_date ? ` until ${formatDate(l.end_date)}` : ''}</p>
            </div>
            <div className="text-right">
              <p className="text-lg font-bold">{money(l.monthly_rent)}<span className="text-sm font-normal text-slate-500"> /month</span></p>
              {l.deposit != null && <p className="text-xs text-slate-500">Deposit paid: {money(l.deposit)}</p>}
            </div>
          </div>
        ))}
        <Link to="/tenant/maintenance?new=1" className="btn btn-primary mt-3">Report a problem</Link>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="panel">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-bold">Recent invoices</h2>
            <Link to="/tenant/invoices" className="text-sm font-semibold text-blue-600">See all</Link>
          </div>
          <ul className="divide-y divide-slate-100">
            {data.invoices.slice(0, 5).map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span>{i.kind} &middot; {formatPeriod(i.period)}</span>
                <span className="flex items-center gap-2"><span className="tabular-nums">{money(i.amount)}</span><Badge value={i.status} /></span>
              </li>
            ))}
            {!data.invoices.length && <li className="py-3 text-slate-500">No invoices yet</li>}
          </ul>
        </section>
        <section className="panel">
          <h2 className="mb-2 text-lg font-bold">Recent payments</h2>
          <ul className="divide-y divide-slate-100">
            {data.payments.slice(0, 5).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span>{formatDate(p.paid_on)} &middot; {p.method}{p.reference ? <span className="ml-1 font-mono text-xs text-slate-500">{p.reference}</span> : null}</span>
                <span className="font-semibold tabular-nums text-green-700">{money(p.amount)}</span>
              </li>
            ))}
            {!data.payments.length && <li className="py-3 text-slate-500">No payments recorded yet</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
