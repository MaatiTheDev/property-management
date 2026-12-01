import { CUSTOMER_TYPES, opts } from '../lib/constants';
import { formatDate } from '../lib/format';
import ResourcePage from '../components/ResourcePage';

const cfg = {
  title: 'Tenants', singular: 'Tenant', addLabel: 'Add Tenant', resource: 'customers',
  nameOf: (r) => r.name,
  filters: [{ name: 'type', label: 'types', options: CUSTOMER_TYPES }],
  columns: [
    { label: 'ID', key: 'code' },
    { label: 'Name', key: 'name' },
    { label: 'Phone', key: 'phone' },
    { label: 'Email', key: 'email' },
    { label: 'ID No.', key: 'id_number' },
    { label: 'Type', key: 'type' },
    { label: 'Active rentals', num: true, key: 'active_leases' },
    { label: 'Added', render: (r) => formatDate(r.created_at) },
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
};

export default function Customers() {
  return <ResourcePage cfg={cfg} />;
}
