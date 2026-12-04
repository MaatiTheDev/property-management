import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../lib/api';
import { formatDate, unitLabel } from '../lib/format';
import { MAINTENANCE_CATEGORIES, MAINTENANCE_PRIORITIES, MAINTENANCE_STATUSES, opts } from '../lib/constants';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import ResourcePage from '../components/ResourcePage';
import { Modal } from '../components/Modal';
import Badge from '../components/Badge';
import MaintenanceTimeline, { CategoryTag } from '../components/MaintenanceTimeline';

export default function Maintenance() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [initialFilters] = useState(() => (params.get('status') ? { status: params.get('status') } : undefined));
  const [buildings, setBuildings] = useState([]);
  useEffect(() => { api('/buildings').then(setBuildings).catch(() => {}); }, []);
  const [managing, setManaging] = useState(null); // { id, reload }

  const cfg = useMemo(() => ({
    title: 'Maintenance', singular: 'Request', addLabel: 'Log Request', resource: 'maintenance',
    description: 'Requests from tenants (through the tenant portal) and ones logged by staff. Tenants get an SMS when the status changes.',
    nameOf: (r) => `${r.code} ${r.title}`,
    canEdit: () => false,
    canDelete: () => user.role === 'admin',
    filters: [
      { name: 'status', label: 'statuses', options: MAINTENANCE_STATUSES },
      { name: 'category', label: 'categories', options: MAINTENANCE_CATEGORIES },
      { name: 'priority', label: 'priorities', options: MAINTENANCE_PRIORITIES },
      { name: 'building_id', label: 'buildings', options: buildings.map((b) => [String(b.id), b.name]) },
    ],
    columns: [
      { label: 'Request', render: (r) => <><div className="font-semibold">{r.title}</div><div className="text-xs text-slate-500">{r.code} &middot; {formatDate(r.created_at)} &middot; by {r.reported_by}</div></> },
      { label: 'Type', render: (r) => <CategoryTag category={r.category} label={r.category_label} /> },
      { label: 'Unit / Tenant', render: (r) => <><div className="whitespace-nowrap">{unitLabel(r)}</div><div className="whitespace-nowrap text-xs text-slate-500">{r.customer_name}</div></> },
      { label: 'Priority', render: (r) => <Badge value={r.priority} /> },
      { label: 'Status', render: (r) => <Badge value={r.status} /> },
      { label: 'Assigned to', render: (r) => r.assigned_to || <span className="text-slate-400">-</span> },
    ],
    rowActions: [{ label: 'Manage', onClick: (r, reload) => setManaging({ id: r.id, reload }) }],
    form: async () => {
      const leases = (await api('/leases')).filter((l) => ['Active', 'Pending'].includes(l.status));
      return [
        { name: 'lease_id', label: 'Tenant and unit', type: 'select', required: true, full: true,
          options: leases.map((l) => [l.id, `${l.customer_name} - ${unitLabel(l)}`]) },
        { name: 'category', label: 'Type of maintenance', type: 'select', options: opts(MAINTENANCE_CATEGORIES), required: true },
        { name: 'other_category', label: 'If "Other", what type?' },
        { name: 'title', label: 'Short summary', required: true, full: true },
        { name: 'description', label: 'Details', type: 'textarea' },
        { name: 'priority', label: 'Priority', type: 'select', options: opts(MAINTENANCE_PRIORITIES), required: true, default: 'Normal' },
      ];
    },
  }), [buildings, user.role]);

  return (
    <>
      <ResourcePage cfg={cfg} initialFilters={initialFilters} />
      <ManageRequest target={managing} onClose={() => setManaging(null)} />
    </>
  );
}

function ManageRequest({ target, onClose }) {
  const { money, settings } = useAuth();
  const toast = useToast();
  const [m, setM] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setM(null);
    setError('');
    if (target) api(`/maintenance/${target.id}`).then(setM, (e) => toast(e.message, true));
  }, [target, toast]);

  async function save(fd) {
    setBusy(true);
    setError('');
    const body = {
      status: fd.get('status'), priority: fd.get('priority'), assigned_to: fd.get('assigned_to'),
      cost: fd.get('cost'), comment: fd.get('comment'), notify: fd.get('notify') === 'on',
    };
    try {
      const r = await api(`/maintenance/${m.id}`, { method: 'PUT', body });
      setM(r);
      target.reload();
      toast(r.sms ? (r.sms.status === 'Sent' ? `Saved. ${r.customer_name} was notified by SMS.`
        : r.sms.status === 'Logged' ? 'Saved. SMS recorded in Messages (SMS not set up).' : `Saved, but the SMS failed: ${r.sms.detail}`) : 'Saved');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function charge() {
    setBusy(true);
    try {
      const r = await api(`/maintenance/${m.id}/charge`, { method: 'POST' });
      setM(r);
      target.reload();
      toast(`Repair cost added to ${r.customer_name}'s invoices`);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  return (
    <Modal open={!!target} title={m ? `${m.code} - ${m.title}` : 'Maintenance request'} onClose={onClose} onSubmit={save}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
        <button type="submit" className="btn btn-primary" disabled={busy || !m}>{busy ? 'Saving...' : 'Save update'}</button>
      </>}>
      {m && (
        <div key={m.updated_at} className="grid gap-4 pb-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <CategoryTag category={m.category} label={m.category_label} /><Badge value={m.status} />
            <span className="text-slate-500">{unitLabel(m)} &middot; {m.customer_name} {m.customer_phone && `(${m.customer_phone})`}</span>
          </div>
          {m.description && <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm">{m.description}</p>}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">Status
              <select name="status" className="input" defaultValue={m.status}>{MAINTENANCE_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">Priority
              <select name="priority" className="input" defaultValue={m.priority}>{MAINTENANCE_PRIORITIES.map((s) => <option key={s}>{s}</option>)}</select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">Assigned to (caretaker / fundi)
              <input name="assigned_to" className="input" defaultValue={m.assigned_to || ''} placeholder="e.g. John (plumber) 0733 000 111" />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">Repair cost ({settings.currency})
              <input name="cost" type="number" min={0} step="any" className="input" defaultValue={m.cost ?? ''} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700 sm:col-span-2">Comment (visible to the tenant)
              <textarea name="comment" rows={2} className="input" />
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
              <input type="checkbox" name="notify" defaultChecked /> Send the tenant an SMS if the status changes
            </label>
          </div>

          {m.cost > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm">
              {m.invoice_id
                ? <span>Repair cost of {money(m.cost)} has been charged to the tenant (INV{String(m.invoice_id).padStart(4, '0')}).</span>
                : <><span>Is the tenant responsible for this repair?</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={charge} disabled={busy || !m.lease_id}>Charge {money(m.cost)} to tenant</button></>}
            </div>
          )}
          <p role="alert" className="min-h-5 text-sm text-red-600">{error}</p>
          <div>
            <h3 className="mb-2 font-semibold">History</h3>
            <MaintenanceTimeline updates={m.updates} viewer="staff" />
          </div>
        </div>
      )}
    </Modal>
  );
}
