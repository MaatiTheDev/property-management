import ResourcePage from '../components/ResourcePage';
import Badge from '../components/Badge';
import { formatDate } from '../lib/format';
import { useAuth } from '../context/AuthContext';

const KIND_LABELS = { invoice: 'Invoice reminder', arrears: 'Arrears reminder', auto_arrears: 'Automatic arrears', due_soon: 'Due soon (automatic)' };

export function SmsNotice() {
  return (
    <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <strong>SMS sending is not set up yet.</strong> Reminders are recorded on the Messages page but not delivered.
      To send real SMS, create an Africa&apos;s Talking account and add <code className="rounded bg-amber-100 px-1">AT_USERNAME</code> and{' '}
      <code className="rounded bg-amber-100 px-1">AT_API_KEY</code> to <code className="rounded bg-amber-100 px-1">backend/.env</code>, then restart the backend.
    </div>
  );
}

const cfg = {
  title: 'Messages', singular: 'Message', resource: 'messages', readOnly: true,
  description: 'Every SMS reminder sent or recorded by the system.',
  filters: [{ name: 'status', label: 'statuses', options: ['Sent', 'Logged', 'Failed'] }],
  columns: [
    { label: 'Date', render: (r) => <span className="whitespace-nowrap">{formatDate(r.created_at)}</span> },
    { label: 'To', render: (r) => <><div>{r.customer_name || '-'}</div><div className="text-xs text-slate-500">{r.to_phone}</div></> },
    { label: 'Type', render: (r) => KIND_LABELS[r.kind] || r.kind },
    { label: 'Message', render: (r) => <p className="max-w-md text-slate-700">{r.message}</p> },
    { label: 'Status', render: (r) => <span title={r.detail || ''}><Badge value={r.status} /></span> },
  ],
};

export default function Messages() {
  const { settings } = useAuth();
  return (
    <>
      {!settings.sms_configured && <SmsNotice />}
      <ResourcePage cfg={cfg} />
    </>
  );
}
