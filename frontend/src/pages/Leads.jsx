import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import { CUSTOMER_TYPES, LEAD_SOURCES, LEAD_STATUSES, opts } from '../lib/constants';
import { useToast } from '../context/ToastContext';
import ResourcePage from '../components/ResourcePage';
import { FormModal } from '../components/Modal';
import Badge from '../components/Badge';

export default function Leads() {
  const toast = useToast();
  const [converting, setConverting] = useState(null); // { lead, reload }

  const cfg = useMemo(() => ({
    title: 'Leads', singular: 'Lead', addLabel: 'Add Lead', resource: 'leads',
    nameOf: (r) => r.name,
    filters: [
      { name: 'status', label: 'statuses', options: LEAD_STATUSES },
      { name: 'source', label: 'sources', options: LEAD_SOURCES },
    ],
    columns: [
      { label: 'ID', key: 'code' },
      { label: 'Name', key: 'name' },
      { label: 'Contact', render: (r) => <>{r.phone}{r.phone && r.email && <br />}{r.email}</> },
      { label: 'Source', key: 'source' },
      { label: 'Interested in', render: (r) => r.property_title || '-' },
      { label: 'Status', render: (r) => <Badge value={r.status} /> },
    ],
    rowActions: [{
      label: 'Convert',
      show: (r) => r.status !== 'Converted' && r.status !== 'Lost',
      onClick: (lead, reload) => setConverting({ lead, reload }),
    }],
    form: async () => {
      const properties = await api('/properties');
      return [
        { name: 'name', label: 'Full name', required: true },
        { name: 'phone', label: 'Phone', type: 'tel' },
        { name: 'email', label: 'Email', type: 'email' },
        { name: 'source', label: 'Source', type: 'select', options: opts(LEAD_SOURCES), required: true, default: 'Website' },
        { name: 'property_id', label: 'Interested in property', type: 'select', options: properties.map((p) => [p.id, `${p.code} - ${p.title}`]) },
        { name: 'status', label: 'Status', type: 'select', options: opts(LEAD_STATUSES), required: true, default: 'New' },
        { name: 'notes', label: 'Notes', type: 'textarea' },
      ];
    },
  }), []);

  return (
    <>
      <ResourcePage cfg={cfg} />
      <FormModal open={!!converting} title={`Convert ${converting?.lead.name ?? ''} to tenant`} submitLabel="Convert"
        fields={[{ name: 'type', label: 'Add as', type: 'select', options: opts(CUSTOMER_TYPES), required: true }]}
        onClose={() => setConverting(null)}
        onSubmit={async (v) => {
          await api(`/leads/${converting.lead.id}/convert`, { method: 'POST', body: v });
          toast(`${converting.lead.name} added to Tenants`);
          converting.reload();
        }} />
    </>
  );
}
