import { useState } from 'react';
import { useTenant } from '../../context/TenantAuthContext';
import { useToast } from '../../context/ToastContext';

const labelCls = 'flex flex-col gap-1.5 text-sm font-semibold text-slate-700';

export function PasswordForm({ onDone, currentLabel = 'Current password' }) {
  const { api } = useTenant();
  const toast = useToast();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setError('');
    if (fd.get('new_password') !== fd.get('confirm')) return setError('The new passwords do not match');
    setBusy(true);
    try {
      await api('/tenant/password', { method: 'POST', body: { current_password: fd.get('current_password'), new_password: fd.get('new_password') } });
      form.reset();
      toast('Password updated');
      await onDone?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3.5">
      <label className={labelCls}>{currentLabel}<input type="password" name="current_password" required autoComplete="current-password" className="input" /></label>
      <label className={labelCls}>New password (at least 8 characters)<input type="password" name="new_password" required minLength={8} autoComplete="new-password" className="input" /></label>
      <label className={labelCls}>Confirm new password<input type="password" name="confirm" required minLength={8} autoComplete="new-password" className="input" /></label>
      <p role="alert" className="min-h-5 text-sm text-red-600">{error}</p>
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save new password'}</button>
    </form>
  );
}

export default function TenantAccount() {
  const { me } = useTenant();
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="panel">
        <h1 className="mb-3 text-xl font-bold">Your details</h1>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-slate-500">Name</dt><dd className="font-semibold">{me.name}</dd>
          <dt className="text-slate-500">Phone</dt><dd>{me.phone || '-'}</dd>
          <dt className="text-slate-500">Email</dt><dd>{me.email || '-'}</dd>
          <dt className="text-slate-500">Sign-in ID</dt><dd className="font-mono">{me.login}</dd>
        </dl>
        <p className="mt-3 text-xs text-slate-500">To change your phone number or email, contact the management office.</p>
      </section>
      <section className="panel">
        <h2 className="mb-3 text-lg font-bold">Change password</h2>
        <PasswordForm />
      </section>
    </div>
  );
}
