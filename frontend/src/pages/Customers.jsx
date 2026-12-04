import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import { CUSTOMER_TYPES, opts } from '../lib/constants';
import { formatDate } from '../lib/format';
import { useToast } from '../context/ToastContext';
import ResourcePage from '../components/ResourcePage';
import { FormModal, Modal } from '../components/Modal';
import Badge from '../components/Badge';

export default function Customers() {
  const toast = useToast();
  const [accountFor, setAccountFor] = useState(null); // { customer, mode: 'create'|'reset', reload }
  const [credentials, setCredentials] = useState(null);

  const cfg = useMemo(() => ({
    title: 'Tenants', singular: 'Tenant', addLabel: 'Add Tenant', resource: 'customers',
    description: 'Create a tenant portal login so tenants can see their invoices and report maintenance issues themselves.',
    nameOf: (r) => r.name,
    filters: [{ name: 'type', label: 'types', options: CUSTOMER_TYPES }],
    columns: [
      { label: 'ID', key: 'code' },
      { label: 'Name', render: (r) => <><div className="font-semibold">{r.name}</div><div className="text-xs text-slate-500">{r.type}</div></> },
      { label: 'Phone', render: (r) => <span className="whitespace-nowrap">{r.phone}</span> },
      { label: 'Email', key: 'email' },
      { label: 'ID No.', key: 'id_number' },
      { label: 'Active rentals', num: true, key: 'active_leases' },
      { label: 'Portal', render: (r) => (
        <><Badge value={r.portal_status} />
          {r.portal_status !== 'None' && <div className="text-xs text-slate-500">{r.portal_last_login ? `last in ${formatDate(r.portal_last_login)}` : 'never signed in'}</div>}</>
      ) },
    ],
    rowActions: [
      { label: 'Create login', show: (r) => r.portal_status === 'None', onClick: (customer, reload) => setAccountFor({ customer, mode: 'create', reload }) },
      { label: 'Reset password', show: (r) => r.portal_status !== 'None', onClick: (customer, reload) => setAccountFor({ customer, mode: 'reset', reload }) },
      { label: 'Disable', show: (r) => r.portal_status === 'Active', onClick: (c, reload) => setActive(c, false, reload) },
      { label: 'Enable', show: (r) => r.portal_status === 'Disabled', onClick: (c, reload) => setActive(c, true, reload) },
    ],
    form: async () => [
      { name: 'name', label: 'Full name', required: true },
      { name: 'type', label: 'Type', type: 'select', options: opts(CUSTOMER_TYPES), required: true, default: 'Tenant' },
      { name: 'phone', label: 'Phone', type: 'tel' },
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'id_number', label: 'National ID / Passport No.' },
      { name: 'address', label: 'Address' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function setActive(c, active, reload) {
    try {
      await api(`/customers/${c.id}/account`, { method: 'PUT', body: { active } });
      toast(active ? `${c.name} can sign in again` : `${c.name}'s portal access is disabled`);
      reload();
    } catch (e) { toast(e.message, true); }
  }

  const c = accountFor?.customer;
  return (
    <>
      <ResourcePage cfg={cfg} />

      <FormModal open={!!accountFor} submitLabel={accountFor?.mode === 'reset' ? 'Reset password' : 'Create login'}
        title={accountFor?.mode === 'reset' ? `Reset portal password - ${c?.name}` : `Create portal login - ${c?.name}`}
        fields={[{
          name: 'send_sms', label: 'Send the login details to the tenant by SMS?', type: 'select', required: true, full: true,
          options: c?.phone ? [['yes', `Yes, send to ${c.phone}`], ['no', 'No, I will give them the details myself']] : [['no', 'No phone number - I will give them the details myself']],
        }]}
        onClose={() => setAccountFor(null)}
        onSubmit={async (v) => {
          const { customer, mode, reload } = accountFor;
          const r = await api(`/customers/${customer.id}/account${mode === 'reset' ? '/reset' : ''}`, { method: 'POST', body: { send_sms: v.send_sms === 'yes' } });
          setCredentials({ ...r, name: customer.name });
          reload();
        }} />

      <Modal open={!!credentials} title={`Portal login for ${credentials?.name ?? ''}`} onClose={() => setCredentials(null)}
        footer={<button type="button" className="btn btn-primary" onClick={() => setCredentials(null)}>Done</button>}>
        {credentials && (
          <div className="grid gap-3 pb-3 text-sm">
            <p>Give these details to the tenant. The temporary password is shown <strong>only once</strong>; they will be asked to choose their own password when they first sign in.</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg bg-slate-50 p-4">
              <dt className="text-slate-500">Website</dt><dd className="font-mono">{credentials.portal_url}</dd>
              <dt className="text-slate-500">Sign in with</dt><dd className="font-mono">{credentials.login}</dd>
              <dt className="text-slate-500">Temporary password</dt><dd className="font-mono text-lg font-bold tracking-wider">{credentials.temp_password}</dd>
            </dl>
            {credentials.sms && (
              <p className={credentials.sms.status === 'Failed' ? 'text-red-600' : 'text-slate-600'}>
                {credentials.sms.status === 'Sent' ? 'The details were also sent by SMS.'
                  : credentials.sms.status === 'Logged' ? 'SMS is not set up yet, so nothing was sent. Please share the details yourself.'
                    : `The SMS could not be sent: ${credentials.sms.detail}`}
              </p>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
