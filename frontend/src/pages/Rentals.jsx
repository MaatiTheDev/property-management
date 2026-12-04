import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import { formatDate, today, unitLabel } from '../lib/format';
import { LEASE_STATUSES, opts } from '../lib/constants';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import ResourcePage from '../components/ResourcePage';
import { FormModal } from '../components/Modal';
import Badge from '../components/Badge';

export default function Rentals() {
  const { money, settings } = useAuth();
  const toast = useToast();
  const [ending, setEnding] = useState(null); // { lease, reload }

  const cfg = useMemo(() => ({
    title: 'Rentals', singular: 'Rental', addLabel: 'New Rental', resource: 'leases',
    description: 'Pending reserves the property, Active marks it as rented, and Ended or Cancelled makes it available again.',
    nameOf: (r) => `${r.code} - ${r.property_title} (${r.customer_name})`,
    filters: [{ name: 'status', label: 'statuses', options: LEASE_STATUSES }],
    columns: [
      { label: 'ID', key: 'code' },
      { label: 'Property / Unit', render: (r) => <>{unitLabel(r)}<div className="text-xs text-slate-500">{r.property_type}</div></> },
      { label: 'Tenant', render: (r) => <>{r.customer_name}<div className="text-xs text-slate-500">{r.customer_phone}</div></> },
      { label: 'Rent / month', num: true, render: (r) => money(r.monthly_rent) },
      { label: 'Start', render: (r) => formatDate(r.start_date) },
      { label: 'End', render: (r) => (r.end_date ? formatDate(r.end_date) : <span className="text-slate-400">Open</span>) },
      { label: 'Status', render: (r) => <Badge value={r.status} /> },
    ],
    rowActions: [
      { label: 'Activate', show: (r) => r.status === 'Pending',
        onClick: async (lease, reload) => {
          try {
            await api(`/leases/${lease.id}`, { method: 'PUT', body: { status: 'Active' } });
            toast(`${lease.customer_name} has moved in`);
            reload();
          } catch (e) { toast(e.message, true); }
        } },
      { label: 'End tenancy', show: (r) => r.status === 'Active', onClick: (lease, reload) => setEnding({ lease, reload }) },
    ],
    form: async () => {
      const [properties, customers] = await Promise.all([api('/properties'), api('/customers')]);
      return [
        { name: 'property_id', label: 'Property', type: 'select', required: true, full: true,
          options: properties.map((p) => [p.id, `${p.building_name ? `${p.building_name} ${p.unit_number}` : p.title} - ${p.type} (${p.status}, ${money(p.rent)}/mo)`]) },
        { name: 'customer_id', label: 'Tenant', type: 'select', required: true, full: true,
          options: customers.filter((c) => c.type !== 'Landlord').map((c) => [c.id, `${c.code} - ${c.name}${c.phone ? ` (${c.phone})` : ''}`]) },
        { name: 'monthly_rent', label: `Monthly rent (${settings.currency})`, type: 'number', required: true },
        { name: 'deposit', label: `Deposit paid (${settings.currency})`, type: 'number' },
        { name: 'start_date', label: 'Start date', type: 'date', required: true, default: today() },
        { name: 'end_date', label: 'End date (optional)', type: 'date' },
        { name: 'status', label: 'Status', type: 'select', options: opts(LEASE_STATUSES), required: true, default: 'Pending' },
        { name: 'notes', label: 'Notes', type: 'textarea' },
      ];
    },
  }), [money, settings.currency, toast]);

  return (
    <>
      <ResourcePage cfg={cfg} />
      <FormModal open={!!ending} title={`End tenancy - ${ending?.lease.customer_name ?? ''}`} submitLabel="End tenancy"
        fields={[{ name: 'end_date', label: 'Move-out date', type: 'date', required: true, default: today() }]}
        onClose={() => setEnding(null)}
        onSubmit={async (v) => {
          await api(`/leases/${ending.lease.id}`, { method: 'PUT', body: { status: 'Ended', end_date: v.end_date } });
          toast(`${ending.lease.property_title} is available again`);
          ending.reload();
        }} />
    </>
  );
}
