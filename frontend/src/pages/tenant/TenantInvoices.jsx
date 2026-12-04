import { useState } from 'react';
import { useTenant } from '../../context/TenantAuthContext';
import { formatDate, formatPeriod } from '../../lib/format';
import Badge from '../../components/Badge';
import { Modal } from '../../components/Modal';
import { ErrorText, Loading } from '../../components/PageTitle';
import { useSummary } from './TenantHome';

export default function TenantInvoices() {
  const { api, money } = useTenant();
  const { data, error } = useSummary();
  const [filter, setFilter] = useState('open');
  const [detail, setDetail] = useState(null);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Loading />;
  const list = filter === 'open' ? data.invoices.filter((i) => i.balance > 0) : data.invoices;

  async function open(i) {
    try { setDetail(await api(`/tenant/invoices/${i.id}`)); } catch { /* ignore */ }
  }

  return (
    <section className="panel">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Invoices</h1>
        <div className="inline-flex rounded-lg bg-slate-100 p-1 text-sm font-semibold">
          {[['open', 'Unpaid'], ['all', 'All']].map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={`rounded-md px-3 py-1 ${filter === k ? 'bg-white shadow' : 'text-slate-500'}`}>{l}</button>
          ))}
        </div>
      </div>
      {!list.length ? <p className="py-6 text-center text-slate-500">{filter === 'open' ? 'Nothing to pay. You are up to date.' : 'No invoices yet.'}</p> : (
        <ul className="divide-y divide-slate-100">
          {list.map((i) => (
            <li key={i.id}>
              <button onClick={() => open(i)} className="flex w-full items-center justify-between gap-3 py-3 text-left hover:bg-slate-50">
                <div className="min-w-0">
                  <p className="font-semibold">{i.kind} &middot; {formatPeriod(i.period)}</p>
                  <p className="truncate text-xs text-slate-500">{i.code} &middot; {i.unit} &middot; due {formatDate(i.due_date)}{i.days_overdue > 0 ? ` (${i.days_overdue} days late)` : ''}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-semibold tabular-nums">{money(i.balance > 0 ? i.balance : i.amount)}</p>
                  <Badge value={i.status} />
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      <Modal open={!!detail} title={detail ? `${detail.code} - ${detail.kind} ${formatPeriod(detail.period)}` : ''} onClose={() => setDetail(null)}
        footer={<button type="button" className="btn btn-ghost" onClick={() => setDetail(null)}>Close</button>}>
        {detail && (
          <div className="grid gap-3 pb-3 text-sm">
            {detail.description && <p className="text-slate-600">{detail.description}</p>}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
              <dt className="text-slate-500">Unit</dt><dd>{detail.unit}</dd>
              <dt className="text-slate-500">Due date</dt><dd>{formatDate(detail.due_date)}</dd>
              <dt className="text-slate-500">Amount</dt><dd className="tabular-nums">{money(detail.amount)}</dd>
              <dt className="text-slate-500">Paid</dt><dd className="tabular-nums">{money(detail.paid)}</dd>
              <dt className="text-slate-500">Balance</dt><dd className="font-bold tabular-nums">{money(detail.balance)} <Badge value={detail.status} /></dd>
            </dl>
            <h3 className="mt-2 font-semibold">Payments</h3>
            {!detail.payments.length ? <p className="text-slate-500">No payments yet.</p> : (
              <ul className="divide-y divide-slate-100">
                {detail.payments.map((p) => (
                  <li key={p.id} className="flex justify-between py-1.5">
                    <span>{formatDate(p.paid_on)} &middot; {p.method}{p.reference && <span className="ml-1 font-mono text-xs text-slate-500">{p.reference}</span>}</span>
                    <span className="tabular-nums">{money(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Modal>
    </section>
  );
}
