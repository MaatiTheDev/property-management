import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { formatDate } from '../lib/format';
import { CURRENCIES } from '../lib/constants';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import PageTitle from '../components/PageTitle';
import Badge from '../components/Badge';
import { ConfirmModal, FormModal } from '../components/Modal';

const labelCls = 'flex flex-col gap-1.5 text-sm font-semibold text-slate-700';

export default function Settings() {
  const { user, settings, setSettings } = useAuth();
  const toast = useToast();
  const isAdmin = user.role === 'admin';

  async function saveCompany(e) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      setSettings(await api('/settings', { method: 'PUT', body: { company_name: fd.get('company_name'), currency: fd.get('currency') } }));
      toast('Settings saved');
    } catch (err) { toast(err.message, true); }
  }

  async function changePassword(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    if (fd.get('new_password') !== fd.get('confirm')) return toast('New passwords do not match', true);
    try {
      await api('/auth/password', { method: 'POST', body: { current_password: fd.get('current_password'), new_password: fd.get('new_password') } });
      form.reset();
      toast('Password updated');
    } catch (err) { toast(err.message, true); }
  }

  return (
    <>
      <PageTitle title="Settings" />
      <div className="mb-5 grid gap-5 xl:grid-cols-2">
        <section className="panel">
          <h2 className="mb-3.5 text-lg font-bold">Company</h2>
          <form onSubmit={saveCompany} className="grid gap-3.5 sm:grid-cols-2">
            <label className={`${labelCls} sm:col-span-2`}>Company name
              <input name="company_name" className="input" defaultValue={settings.company_name} disabled={!isAdmin} required maxLength={100} />
            </label>
            <label className={labelCls}>Currency
              <select name="currency" className="input" defaultValue={settings.currency} disabled={!isAdmin}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <div className="sm:col-span-2">
              {isAdmin ? <button className="btn btn-primary">Save</button>
                : <p className="text-sm text-slate-500">Only admins can change these.</p>}
            </div>
          </form>
        </section>

        <section className="panel">
          <h2 className="mb-3.5 text-lg font-bold">Change Password</h2>
          <form onSubmit={changePassword} className="grid gap-3.5 sm:grid-cols-2">
            <label className={`${labelCls} sm:col-span-2`}>Current password
              <input type="password" name="current_password" className="input" required autoComplete="current-password" />
            </label>
            <label className={labelCls}>New password
              <input type="password" name="new_password" className="input" required minLength={8} autoComplete="new-password" />
            </label>
            <label className={labelCls}>Confirm new password
              <input type="password" name="confirm" className="input" required minLength={8} autoComplete="new-password" />
            </label>
            <div className="sm:col-span-2"><button className="btn btn-primary">Update password</button></div>
          </form>
        </section>
      </div>
      <Billing isAdmin={isAdmin} />
      {isAdmin && <Users currentUserId={user.id} />}
    </>
  );
}

function Users({ currentUserId }) {
  const toast = useToast();
  const [users, setUsers] = useState([]);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const load = useCallback(() => api('/users').then(setUsers, (e) => toast(e.message, true)), [toast]);
  useEffect(() => { load(); }, [load]);

  async function remove(u) {
    try {
      await api(`/users/${u.id}`, { method: 'DELETE' });
      toast('User deleted');
      load();
    } catch (e) { toast(e.message, true); }
  }

  return (
    <section className="panel">
      <div className="mb-3.5 flex items-center justify-between">
        <h2 className="text-lg font-bold">Users</h2>
        <button className="btn btn-primary btn-sm" onClick={() => setAdding(true)}>+ Add User</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead><tr><th className="th">Name</th><th className="th">Email</th><th className="th">Role</th><th className="th">Added</th><th className="th" /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td className="td">{u.name}</td><td className="td">{u.email}</td>
                <td className="td"><Badge value={u.role} /></td><td className="td">{formatDate(u.created_at)}</td>
                <td className="td text-right">
                  {u.id === currentUserId ? <small className="text-slate-500">(you)</small>
                    : <button className="btn btn-danger btn-sm" onClick={() => setDeleting(u)}>Delete</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <FormModal open={adding} title="Add User" onClose={() => setAdding(false)}
        fields={[
          { name: 'name', label: 'Name', required: true },
          { name: 'email', label: 'Email', type: 'email', required: true, autocomplete: 'off' },
          { name: 'password', label: 'Password (min 8 chars)', type: 'password', required: true, autocomplete: 'new-password' },
          { name: 'role', label: 'Role', type: 'select', options: [['agent', 'Agent'], ['admin', 'Admin']], required: true },
        ]}
        onSubmit={async (v) => { await api('/users', { method: 'POST', body: v }); toast('User added'); load(); }} />
      <ConfirmModal open={!!deleting} onClose={() => setDeleting(null)} onConfirm={() => remove(deleting)}
        message={deleting && `Delete user "${deleting.name}"?`} />
    </section>
  );
}

function Billing({ isAdmin }) {
  const { settings, setSettings } = useAuth();
  const toast = useToast();

  async function save(e) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      setSettings(await api('/settings', {
        method: 'PUT',
        body: {
          rent_due_day: fd.get('rent_due_day'),
          auto_invoice: fd.get('auto_invoice'),
          auto_reminders: fd.get('auto_reminders'),
          reminder_days_before: fd.get('reminder_days_before'),
        },
      }));
      toast('Billing settings saved');
    } catch (err) { toast(err.message, true); }
  }

  return (
    <section className="panel mb-5">
      <h2 className="mb-1 text-lg font-bold">Billing &amp; SMS Reminders</h2>
      <p className="mb-4 text-sm">
        SMS:{' '}
        {settings.sms_configured
          ? <span className="font-semibold text-green-700">Connected to Africa&apos;s Talking</span>
          : <span className="font-semibold text-amber-700">Not set up - reminders are recorded in Messages but not sent.</span>}
      </p>
      <form onSubmit={save} className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <label className={labelCls}>Rent due on day
          <input name="rent_due_day" type="number" min={1} max={28} required className="input" defaultValue={settings.rent_due_day} disabled={!isAdmin} />
        </label>
        <label className={labelCls}>Create rent invoices automatically
          <select name="auto_invoice" className="input" defaultValue={settings.auto_invoice} disabled={!isAdmin}>
            <option value="on">On - on the 1st of each month</option><option value="off">Off - I will generate them</option>
          </select>
        </label>
        <label className={labelCls}>Send SMS reminders automatically
          <select name="auto_reminders" className="input" defaultValue={settings.auto_reminders} disabled={!isAdmin}>
            <option value="off">Off</option><option value="on">On</option>
          </select>
        </label>
        <label className={labelCls}>Remind tenants this many days before due
          <input name="reminder_days_before" type="number" min={0} max={14} required className="input" defaultValue={settings.reminder_days_before} disabled={!isAdmin} />
        </label>
        <p className="text-xs text-slate-500 sm:col-span-2 xl:col-span-4">
          With automatic reminders on, each tenant gets one &quot;rent due soon&quot; SMS before the due date, and tenants with overdue balances get a reminder at most once a week.
        </p>
        <div className="sm:col-span-2 xl:col-span-4">
          {isAdmin ? <button className="btn btn-primary">Save billing settings</button> : <p className="text-sm text-slate-500">Only admins can change these.</p>}
        </div>
      </form>
    </section>
  );
}
