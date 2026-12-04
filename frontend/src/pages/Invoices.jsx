import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../lib/api';
import { formatDate, formatPeriod, recentPeriods, today, unitLabel } from '../lib/format';
import { INVOICE_KINDS, INVOICE_STATUSES, PAYMENT_METHODS, opts } from '../lib/constants';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import ResourcePage from '../components/ResourcePage';
import { ConfirmModal, FormModal, Modal } from '../components/Modal';
import Badge from '../components/Badge';

export default function Invoices() {
  const { money, settings, user } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const [initialFilters] = useState(() => {
    const f = {};
    for (const k of ['status', 'customer_id', 'building_id', 'period']) if (params.get(k)) f[k] = params.get(k);
    return Object.keys(f).length ? f : undefined;
  });
  const [buildings, setBuildings] = useState([]);
  useEffect(() => { api('/buildings').then(setBuildings).catch(() => {}); }, []);

  const [paying, setPaying] = useState(null); // { invoice, reload }
  const [generating, setGenerating] = useState(null); // reload fn
  const [viewing, setViewing] = useState(null); // { id, reload }

  const remind = async (inv) => {
    try {
      const r = await api(`/invoices/${inv.id}/remind`, { method: 'POST' });
      toast(r.status === 'Sent' ? `SMS sent to ${inv.customer_name}`
        : r.status === 'Logged' ? 'Reminder recorded in Messages (SMS sending is not set up yet)'
          : `SMS failed: ${r.detail}`, r.status === 'Failed');
    } catch (e) { toast(e.message, true); }
  };

  const cfg = useMemo(() => ({
    title: 'Invoices', singular: 'Invoice', addLabel: 'Add Charge', resource: 'invoices',
    description: settings.auto_invoice === 'on'
      ? `Rent invoices are created automatically each month for active rentals (due on day ${settings.rent_due_day}). Use "Add Charge" for water, repairs and other one-off charges.`
      : 'Automatic invoicing is off (see Settings). Use "Generate rent invoices" each month.',
    nameOf: (r) => `${r.code} (${r.customer_name})`,
    canDelete: (r) => r.paid === 0,
    filters: [
      { name: 'status', label: 'statuses', options: INVOICE_STATUSES },
      { name: 'period', label: 'months', options: recentPeriods(12) },
      { name: 'kind', label: 'charge types', options: INVOICE_KINDS },
      { name: 'building_id', label: 'buildings', options: buildings.map((b) => [String(b.id), b.name]) },
    ],
    headerActions: (reload) => (
      <button className="btn btn-ghost" onClick={() => setGenerating(() => reload)}>Generate rent invoices</button>
    ),
    columns: [
      { label: 'Invoice', key: 'code' },
      { label: 'Tenant / Unit', render: (r) => <><div className="whitespace-nowrap font-medium">{r.customer_name}</div><div className="whitespace-nowrap text-xs text-slate-500">{unitLabel(r)}</div></> },
      { label: 'Charge', render: (r) => <><div className="whitespace-nowrap">{r.kind}</div><div className="whitespace-nowrap text-xs text-slate-500">{formatPeriod(r.period)}</div></> },
      { label: 'Amount', num: true, render: (r) => money(r.amount) },
      { label: 'Balance', num: true, render: (r) => <span className={r.balance > 0 ? 'font-semibold' : 'text-slate-400'}>{money(r.balance)}</span> },
      { label: 'Due', render: (r) => <><span className="whitespace-nowrap">{formatDate(r.due_date)}</span>{r.days_overdue > 0 && <div className="text-xs text-red-600">{r.days_overdue} days late</div>}</> },
      { label: 'Status', render: (r) => <Badge value={r.status} /> },
    ],
    rowActions: [
      { label: 'Pay', show: (r) => r.balance > 0, onClick: (invoice, reload) => setPaying({ invoice, reload }) },
      { label: 'Remind', show: (r) => r.balance > 0, onClick: (r) => remind(r) },
      { label: 'Payments', show: (r) => r.paid > 0, onClick: (r, reload) => setViewing({ id: r.id, reload }) },
    ],
    form: async (row) => {
      const editFields = [
        { name: 'kind', label: 'Charge type', type: 'select', options: opts(INVOICE_KINDS), required: true, default: 'Water' },
        { name: 'period', label: 'For month', type: 'month', required: true, default: today().slice(0, 7) },
        { name: 'description', label: 'Description (shown to tenant)', full: true },
        { name: 'amount', label: `Amount (${settings.currency})`, type: 'number', required: true },
        { name: 'due_date', label: 'Due date', type: 'date', required: true, default: today() },
        { name: 'notes', label: 'Internal notes', type: 'textarea' },
      ];
      if (row) return editFields;
      const leases = (await api('/leases')).filter((l) => l.status === 'Active');
      return [
        { name: 'lease_id', label: 'Tenant and unit', type: 'select', required: true, full: true,
          options: leases.map((l) => [l.id, `${l.customer_name} - ${unitLabel(l)}`]) },
        ...editFields,
      ];
    },
  }), [money, settings, buildings, toast]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <ResourcePage cfg={cfg} initialFilters={initialFilters} />

      <FormModal open={!!paying} submitLabel="Record payment"
        title={paying ? `Record payment - ${paying.invoice.customer_name}, ${paying.invoice.kind} ${formatPeriod(paying.invoice.period)}` : ''}
        values={paying ? { amount: paying.invoice.balance } : {}}
        fields={[
          { name: 'amount', label: `Amount (balance ${paying ? money(paying.invoice.balance) : ''})`, type: 'number', required: true },
          { name: 'paid_on', label: 'Date paid', type: 'date', required: true, default: today() },
          { name: 'method', label: 'Method', type: 'select', options: opts(PAYMENT_METHODS), required: true },
          { name: 'reference', label: 'Reference (M-Pesa code, bank ref)' },
          { name: 'notes', label: 'Notes', type: 'textarea' },
        ]}
        onClose={() => setPaying(null)}
        onSubmit={async (v) => {
          const inv = await api(`/invoices/${paying.invoice.id}/payments`, { method: 'POST', body: v });
          toast(inv.status === 'Paid' ? `${inv.code} is fully paid` : `Payment recorded. Balance: ${money(inv.balance)}`);
          paying.reload();
        }} />

      <FormModal open={!!generating} title="Generate rent invoices" submitLabel="Generate"
        fields={[{ name: 'period', label: 'Month', type: 'month', required: true, default: today().slice(0, 7) }]}
        onClose={() => setGenerating(null)}
        onSubmit={async (v) => {
          const r = await api('/invoices/generate', { method: 'POST', body: v });
          toast(r.created ? `Created ${r.created} rent invoice(s) for ${formatPeriod(r.period)}`
            : `All active rentals already have a rent invoice for ${formatPeriod(r.period)}`);
          generating();
        }} />

      <PaymentsModal target={viewing} isAdmin={user.role === 'admin'} money={money} onClose={() => setViewing(null)} />
    </>
  );
}

function PaymentsModal({ target, isAdmin, money, onClose }) {
  const toast = useToast();
  const [inv, setInv] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const load = () => api(`/invoices/${target.id}`).then(setInv, (e) => toast(e.message, true));
  useEffect(() => { setInv(null); if (target) load(); }, [target]); // eslint-disable-line react-hooks/exhaustive-deps

  async function remove(p) {
    try {
      await api(`/payments/${p.id}`, { method: 'DELETE' });
      toast('Payment deleted');
      load();
      target.reload();
    } catch (e) { toast(e.message, true); }
  }

  return (
    <>
    <Modal open={!!target} onClose={onClose} title={inv ? `${inv.code} - ${inv.customer_name}` : 'Payments'}
      footer={<button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>}>
      {inv && (
        <div className="pb-3">
          <dl className="mb-4 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
            <dt className="text-slate-500">Charge</dt><dd>{inv.kind} {formatPeriod(inv.period)}</dd>
            <dt className="text-slate-500">Unit</dt><dd>{unitLabel(inv)}</dd>
            <dt className="text-slate-500">Amount</dt><dd>{money(inv.amount)}</dd>
            <dt className="text-slate-500">Balance</dt><dd className="font-semibold">{money(inv.balance)} <Badge value={inv.status} /></dd>
          </dl>
          <table className="w-full border-collapse text-sm">
            <thead><tr><th className="th">Date</th><th className="th">Method</th><th className="th">Reference</th><th className="th text-right">Amount</th><th className="th">By</th>{isAdmin && <th className="th" />}</tr></thead>
            <tbody>
              {inv.payments.map((p) => (
                <tr key={p.id}>
                  <td className="td">{formatDate(p.paid_on)}</td><td className="td">{p.method}</td>
                  <td className="td font-mono text-xs">{p.reference || '-'}</td>
                  <td className="td text-right tabular-nums">{money(p.amount)}</td>
                  <td className="td text-xs text-slate-500">{p.recorded_by_name || '-'}</td>
                  {isAdmin && <td className="td text-right"><button type="button" className="btn btn-danger btn-sm" onClick={() => setDeleting(p)}>Delete</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
    <ConfirmModal open={!!deleting} onClose={() => setDeleting(null)} onConfirm={() => remove(deleting)}
      message={deleting && `Delete the ${money(deleting.amount)} payment from ${formatDate(deleting.paid_on)}? The invoice balance will go back up.`} />
    </>
  );
}
