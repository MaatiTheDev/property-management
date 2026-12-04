import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { formatDate } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import PageTitle, { ErrorText, Loading } from '../components/PageTitle';
import StatCard, { StatGrid } from '../components/StatCard';
import { ConfirmModal } from '../components/Modal';
import { SmsNotice } from './Messages';

const BUCKETS = [
  ['b0_30', '1-30 days', 'bg-amber-400'],
  ['b31_60', '31-60 days', 'bg-orange-500'],
  ['b61_90', '61-90 days', 'bg-red-500'],
  ['b90', 'Over 90 days', 'bg-red-800'],
];

function ageBadge(days) {
  const cls = days > 90 ? 'bg-red-800 text-white' : days > 60 ? 'bg-red-100 text-red-800' : days > 30 ? 'bg-orange-100 text-orange-800' : 'bg-amber-100 text-amber-800';
  return <span className={`inline-block whitespace-nowrap rounded-md px-2.5 py-0.5 text-xs font-semibold ${cls}`}>{days} days</span>;
}

export default function Arrears() {
  const { money, settings } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [confirmAll, setConfirmAll] = useState(false);

  const load = useCallback(() => api('/arrears').then((d) => { setData(d); setError(''); }, (e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const describe = (r, name) => (r.status === 'Sent' ? `SMS sent to ${name}`
    : r.status === 'Logged' ? `Reminder for ${name} recorded in Messages (SMS not set up)` : `SMS to ${name} failed: ${r.detail}`);

  async function remindOne(t) {
    setBusy(t.customer_id);
    try {
      const r = await api(`/arrears/${t.customer_id}/remind`, { method: 'POST' });
      toast(describe(r, t.customer_name), r.status === 'Failed');
      load();
    } catch (e) { toast(e.message, true); } finally { setBusy(null); }
  }

  async function remindAll() {
    setBusy('all');
    try {
      const r = await api('/arrears/remind-all', { method: 'POST' });
      const parts = [r.Sent && `${r.Sent} sent`, r.Logged && `${r.Logged} recorded`, r.Failed && `${r.Failed} failed`].filter(Boolean);
      toast(`Reminders: ${parts.join(', ') || 'none'}`, r.Failed > 0);
      load();
    } catch (e) { toast(e.message, true); } finally { setBusy(null); }
  }

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Loading />;
  const t = data.totals;

  return (
    <>
      <PageTitle title="Arrears">
        <button className="btn btn-primary" disabled={!data.tenants.length || busy} onClick={() => setConfirmAll(true)}>
          {busy === 'all' ? 'Sending...' : `Remind all (${data.tenants.length})`}
        </button>
      </PageTitle>
      <p className="-mt-2 mb-4 text-sm text-slate-500">Overdue balances as of {formatDate(data.today)}, grouped by tenant. Only invoices past their due date are counted.</p>
      {!settings.sms_configured && <SmsNotice />}

      <StatGrid>
        <StatCard color="purple" icon="arrears" label="Total Arrears" value={money(t.total)} />
        <StatCard color="orange" icon="customers" label="Tenants in Arrears" value={t.tenants} />
        <StatCard color="blue" icon="invoices" label="Up to 30 days" value={money(t.b0_30)} />
        <StatCard color="green" icon="reports" label="Over 90 days" value={money(t.b90)} />
      </StatGrid>

      {t.total > 0 && (
        <section className="panel mb-5">
          <h2 className="mb-3 text-lg font-bold">Ageing</h2>
          <div className="flex h-4 w-full overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Arrears by age">
            {BUCKETS.map(([k, , color]) => t[k] > 0 && <div key={k} className={color} style={{ width: `${(t[k] / t.total) * 100}%` }} title={money(t[k])} />)}
          </div>
          <ul className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {BUCKETS.map(([k, label, color]) => (
              <li key={k} className="flex items-center gap-2"><i className={`inline-block h-3 w-3 rounded-full ${color}`} />{label}: <strong>{money(t[k])}</strong></li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        {!data.tenants.length ? <p className="py-7 text-center text-slate-500">No overdue balances. Everyone is up to date.</p> : (
          <div className="relative overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead><tr>
                <th className="th">Tenant</th><th className="th">Unit</th><th className="th text-right">Overdue</th>
                <th className="th">Oldest due</th><th className="th">Age</th><th className="th">Last reminder</th><th className="th"><span className="sr-only">Actions</span></th>
              </tr></thead>
              <tbody>
                {data.tenants.map((x) => (
                  <tr key={x.customer_id} className="hover:bg-slate-50">
                    <td className="td"><div className="font-semibold">{x.customer_name}</div><div className="text-xs text-slate-500">{x.customer_phone || 'No phone number'}</div></td>
                    <td className="td">{x.units}</td>
                    <td className="td whitespace-nowrap text-right font-semibold tabular-nums text-red-600">{money(x.total)}
                      <div className="text-xs font-normal text-slate-500">{x.invoices} invoice{x.invoices > 1 ? 's' : ''}</div></td>
                    <td className="td">{formatDate(x.oldest_due)}</td>
                    <td className="td">{ageBadge(x.days_overdue)}</td>
                    <td className="td text-xs text-slate-500">{x.last_reminder ? formatDate(x.last_reminder) : 'Never'}</td>
                    <td className="td whitespace-nowrap text-right">
                      <div className="inline-flex gap-1.5">
                        <Link className="btn btn-ghost btn-sm" to={`/admin/invoices?customer_id=${x.customer_id}&status=Overdue`}>Invoices</Link>
                        <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => remindOne(x)}>{busy === x.customer_id ? 'Sending...' : 'Remind'}</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmModal open={confirmAll} onClose={() => setConfirmAll(false)} onConfirm={remindAll} confirmLabel="Send reminders"
        message={`Send an SMS reminder to all ${data.tenants.length} tenant(s) in arrears?${settings.sms_configured ? '' : ' (SMS is not set up, so they will only be recorded in Messages.)'}`} />
    </>
  );
}
