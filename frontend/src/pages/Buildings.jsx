import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../lib/api';
import { PROPERTY_TYPES, opts } from '../lib/constants';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import ResourcePage from '../components/ResourcePage';
import { FormModal } from '../components/Modal';

export default function Buildings() {
  const { money, settings } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(null); // { building, reload }

  const cfg = useMemo(() => ({
    title: 'Buildings', singular: 'Building', addLabel: 'Add Building', resource: 'buildings',
    description: 'Group units under a building. Use "Add units" to create many units at once, e.g. A1 to A20.',
    nameOf: (r) => r.name,
    columns: [
      { label: 'Building', render: (r) => <><div className="font-semibold">{r.name}</div><div className="text-xs text-slate-500">{r.location}</div></> },
      { label: 'Units', num: true, key: 'units' },
      { label: 'Occupied', num: true, key: 'occupied' },
      { label: 'Vacant', num: true, render: (r) => <span className={r.vacant ? 'font-semibold text-green-700' : ''}>{r.vacant}</span> },
      { label: 'Occupancy', num: true, render: (r) => <Occupancy pct={r.units ? Math.round((r.occupied / r.units) * 100) : 0} /> },
      { label: 'Rent / month', num: true, render: (r) => money(r.rent_roll) },
      { label: 'Arrears', num: true, render: (r) => <span className={r.arrears > 0 ? 'font-semibold text-red-600' : 'text-slate-400'}>{money(r.arrears)}</span> },
    ],
    rowActions: [
      { label: 'Add units', onClick: (building, reload) => setAdding({ building, reload }) },
      { label: 'View units', onClick: (b) => navigate(`/admin/properties?building_id=${b.id}`) },
    ],
    form: async () => [
      { name: 'name', label: 'Building name', required: true, full: true },
      { name: 'location', label: 'Location', required: true, full: true },
      { name: 'description', label: 'Description', type: 'textarea' },
    ],
  }), [money, navigate]);

  return (
    <>
      <ResourcePage cfg={cfg} />
      <FormModal open={!!adding} title={`Add units to ${adding?.building.name ?? ''}`} submitLabel="Create units"
        onClose={() => setAdding(null)}
        fields={[
          { name: 'prefix', label: 'Unit prefix (optional)', default: 'A' },
          { name: 'start', label: 'First number', type: 'number', step: 1, required: true, default: 1 },
          { name: 'count', label: 'How many units', type: 'number', step: 1, required: true, default: 10 },
          { name: 'type', label: 'Category', type: 'select', options: opts(PROPERTY_TYPES), required: true },
          { name: 'rent', label: `Monthly rent (${settings.currency})`, type: 'number', required: true },
          { name: 'deposit', label: `Deposit (${settings.currency})`, type: 'number' },
          { name: 'bathrooms', label: 'Bathrooms', type: 'number', step: 1 },
          { name: 'size_sqft', label: 'Size (sq ft)', type: 'number' },
        ]}
        onSubmit={async (v) => {
          const r = await api(`/buildings/${adding.building.id}/units`, { method: 'POST', body: v });
          toast(r.created.length
            ? `Created ${r.created.length} unit(s): ${r.created[0]} to ${r.created.at(-1)}${r.skipped.length ? ` (${r.skipped.length} already existed)` : ''}`
            : `No units created - ${r.skipped.join(', ')} already exist`, !r.created.length);
          adding.reload();
        }} />
    </>
  );
}

function Occupancy({ pct }) {
  const color = pct >= 80 ? 'bg-green-500' : pct >= 50 ? 'bg-amber-500' : 'bg-red-500';
  return (
    <div className="inline-flex items-center gap-2">
      <div className="h-2 w-16 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
        <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span>{pct}%</span>
    </div>
  );
}
