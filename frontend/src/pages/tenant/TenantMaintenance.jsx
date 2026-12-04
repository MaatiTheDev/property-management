import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTenant } from '../../context/TenantAuthContext';
import { useToast } from '../../context/ToastContext';
import { formatDate } from '../../lib/format';
import { MAINTENANCE_CATEGORIES, MAINTENANCE_PRIORITIES } from '../../lib/constants';
import Badge from '../../components/Badge';
import { Modal } from '../../components/Modal';
import { ErrorText, Loading } from '../../components/PageTitle';
import MaintenanceTimeline, { CATEGORY_STYLE, CategoryTag } from '../../components/MaintenanceTimeline';

const HINTS = {
  Water: 'No water, low pressure, dirty water, tank problems',
  Electricity: 'No power, faulty sockets, lights, tripping breaker',
  Plumbing: 'Leaks, blocked drains or toilet, broken taps or pipes',
  Other: 'Anything else: doors, locks, windows, painting, pests...',
};

export default function TenantMaintenance() {
  const { api } = useTenant();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [leases, setLeases] = useState([]);
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState(null);

  const load = useCallback(() => api('/tenant/maintenance').then(setList, (e) => setError(e.message)), [api]);
  useEffect(() => {
    load();
    api('/tenant/summary').then((s) => setLeases(s.leases.filter((l) => l.status === 'Active'))).catch(() => {});
  }, [api, load]);
  // "?new=1" (from the Home page) opens the form straight away
  useEffect(() => {
    if (params.has('new')) { setCreating(true); setParams({}, { replace: true }); }
  }, [params, setParams]);

  const open = async (m) => {
    try { setViewing(await api(`/tenant/maintenance/${m.id}`)); } catch (e) { toast(e.message, true); }
  };

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!list) return <Loading />;

  return (
    <section className="panel">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Maintenance requests</h1>
        <button className="btn btn-primary" onClick={() => setCreating(true)} disabled={!leases.length}
          title={leases.length ? '' : 'You need an active rental to report a problem'}>+ Report a problem</button>
      </div>
      {!list.length ? <p className="py-6 text-center text-slate-500">You have not reported any problems.</p> : (
        <ul className="divide-y divide-slate-100">
          {list.map((m) => (
            <li key={m.id}>
              <button onClick={() => open(m)} className="flex w-full items-start justify-between gap-3 py-3 text-left hover:bg-slate-50">
                <div className="min-w-0">
                  <div className="mb-1 flex flex-wrap items-center gap-2"><CategoryTag category={m.category} label={m.category_label} />
                    {m.priority === 'Urgent' && <Badge value="Urgent" />}</div>
                  <p className="font-semibold">{m.title}</p>
                  <p className="text-xs text-slate-500">{m.code} &middot; reported {formatDate(m.created_at)}{m.assigned_to ? ` · assigned to ${m.assigned_to}` : ''}</p>
                </div>
                <Badge value={m.status} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <NewRequest open={creating} leases={leases} onClose={() => setCreating(false)}
        onCreated={(m) => { setCreating(false); toast(`Request ${m.code} sent. We will update you here and by SMS.`); load(); setViewing(m); }} />
      <RequestDetail request={viewing} onClose={() => setViewing(null)} onChanged={(m) => { setViewing(m); load(); }} />
    </section>
  );
}

function NewRequest({ open, leases, onClose, onCreated }) {
  const { api } = useTenant();
  const [category, setCategory] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setCategory(''); setError(''); } }, [open]);

  async function submit(fd) {
    if (!category) return setError('Choose the type of maintenance');
    setBusy(true);
    setError('');
    try {
      const body = Object.fromEntries(fd.entries());
      onCreated(await api('/tenant/maintenance', { method: 'POST', body: { ...body, category } }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title="Report a problem" onClose={onClose} onSubmit={submit}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Sending...' : 'Send request'}</button>
      </>}>
      <div className="grid gap-4 pb-2">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-slate-700">Type of maintenance <span className="text-red-600">*</span></legend>
          <div className="grid grid-cols-2 gap-2">
            {MAINTENANCE_CATEGORIES.map((c) => (
              <button type="button" key={c} onClick={() => setCategory(c)} aria-pressed={category === c}
                className={`rounded-xl border-2 p-3 text-left transition ${category === c ? 'border-blue-600 bg-blue-50' : 'border-slate-200 hover:border-slate-300'}`}>
                <span className={`mb-1 inline-flex rounded-lg p-1.5 ${CATEGORY_STYLE[c].cls}`}>
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{CATEGORY_STYLE[c].icon}</svg>
                </span>
                <span className="block font-semibold">{c === 'Plumbing' ? 'Plumbing issue' : c === 'Other' ? 'Other' : c}</span>
                <span className="block text-xs text-slate-500">{HINTS[c]}</span>
              </button>
            ))}
          </div>
        </fieldset>
        {category === 'Other' && (
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">
            <span>What type of maintenance? <span className="text-red-600">*</span></span>
            <input name="other_category" required maxLength={60} autoFocus placeholder="e.g. Door lock, Window, Pest control" className="input" />
          </label>
        )}
        {leases.length > 1 && (
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">Which unit? <span className="sr-only">required</span>
            <select name="lease_id" required className="input">{leases.map((l) => <option key={l.id} value={l.id}>{l.unit}</option>)}</select>
          </label>
        )}
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">
          <span>Short summary <span className="text-red-600">*</span></span>
          <input name="title" required maxLength={120} placeholder="e.g. Kitchen tap is leaking" className="input" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">Details (optional)
          <textarea name="description" rows={3} placeholder="Where exactly, since when, anything we should know" className="input" />
        </label>
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold text-slate-700">How urgent?</legend>
          <div className="flex gap-2">
            {MAINTENANCE_PRIORITIES.map((p) => (
              <label key={p} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm has-[:checked]:border-blue-600 has-[:checked]:bg-blue-50">
                <input type="radio" name="priority" value={p} defaultChecked={p === 'Normal'} />{p}
              </label>
            ))}
          </div>
        </fieldset>
        <p role="alert" className="min-h-5 text-sm text-red-600">{error}</p>
      </div>
    </Modal>
  );
}

function RequestDetail({ request: m, onClose, onChanged }) {
  const { api } = useTenant();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function reply(fd) {
    const message = String(fd.get('message') || '').trim();
    if (!message) return;
    setBusy(true);
    try {
      onChanged(await api(`/tenant/maintenance/${m.id}/comments`, { method: 'POST', body: { message } }));
    } catch (e) { toast(e.message, true); } finally { setBusy(false); }
  }

  async function cancel() {
    setBusy(true);
    try {
      onChanged(await api(`/tenant/maintenance/${m.id}/cancel`, { method: 'POST' }));
      toast('Request cancelled');
    } catch (e) { toast(e.message, true); } finally { setBusy(false); }
  }

  return (
    <Modal open={!!m} title={m ? `${m.code} - ${m.title}` : ''} onClose={onClose} onSubmit={reply}
      footer={<>
        {m?.status === 'Open' && <button type="button" className="btn btn-danger mr-auto" onClick={cancel} disabled={busy}>Cancel request</button>}
        <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
        {m && m.status !== 'Cancelled' && <button type="submit" className="btn btn-primary" disabled={busy}>Send message</button>}
      </>}>
      {m && (
        <div className="grid gap-4 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <CategoryTag category={m.category} label={m.category_label} /><Badge value={m.status} /><Badge value={m.priority} />
          </div>
          {m.description && <p className="whitespace-pre-wrap text-sm text-slate-700">{m.description}</p>}
          {m.assigned_to && <p className="text-sm"><span className="text-slate-500">Assigned to:</span> {m.assigned_to}</p>}
          <MaintenanceTimeline updates={m.updates} viewer="tenant" />
          {m.status !== 'Cancelled' && (
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">
              {m.status === 'Resolved' ? 'Still a problem? Reply to reopen this request' : 'Add a message'}
              <textarea name="message" rows={2} className="input" />
            </label>
          )}
        </div>
      )}
    </Modal>
  );
}
