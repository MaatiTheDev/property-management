import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api, uploadPhoto } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { PROPERTY_STATUSES, PROPERTY_TYPES, opts } from '../lib/constants';
import ResourcePage from '../components/ResourcePage';
import { Modal } from '../components/Modal';
import PropertyImage from '../components/PropertyImage';
import Badge from '../components/Badge';

export default function Properties() {
  const { money, settings } = useAuth();
  const [params, setParams] = useSearchParams();
  // "?new=1" (from the dashboard button) opens the add form once, then is removed from the URL.
  const [openAdd] = useState(() => params.has('new'));
  useEffect(() => {
    if (params.has('new')) setParams((p) => { p.delete('new'); return p; }, { replace: true });
  }, [params, setParams]);
  // "?building_id=3" (from Buildings > View units) pre-filters the list.
  const [initialFilters] = useState(() => (params.get('building_id') ? { building_id: params.get('building_id') } : undefined));
  const [photoFor, setPhotoFor] = useState(null); // { property, reload }
  const [buildings, setBuildings] = useState([]);
  useEffect(() => { api('/buildings').then(setBuildings).catch(() => {}); }, []);

  const cfg = useMemo(() => ({
    title: 'Properties', singular: 'Property', addLabel: 'Add Property', resource: 'properties',
    nameOf: (r) => r.title,
    filters: [
      { name: 'status', label: 'statuses', options: PROPERTY_STATUSES },
      { name: 'type', label: 'categories', options: PROPERTY_TYPES },
      { name: 'building_id', label: 'buildings', options: buildings.map((b) => [String(b.id), b.name]) },
    ],
    columns: [
      { label: 'Photo', render: (r) => <PropertyImage photo={r.photo} type={r.type} className="h-10 w-14 rounded-md" /> },
      { label: 'ID', key: 'code' },
      { label: 'Property / Unit', render: (r) => (r.building_name
        ? <><div className="font-semibold">{r.building_name} &middot; {r.unit_number}</div><div className="text-xs text-slate-500">{r.title}</div></>
        : r.title) },
      { label: 'Category', key: 'type' },
      { label: 'Location', key: 'location' },
      { label: 'Rent / month', num: true, render: (r) => money(r.rent) },
      { label: 'Deposit', num: true, render: (r) => (r.deposit != null ? money(r.deposit) : '-') },
      { label: 'Status', render: (r) => <Badge value={r.status} /> },
    ],
    rowActions: [{ label: 'Photo', onClick: (property, reload) => setPhotoFor({ property, reload }) }],
    form: async () => [
      { name: 'building_id', label: 'Building (leave blank for a standalone property)', type: 'select',
        options: buildings.map((b) => [b.id, b.name]) },
      { name: 'unit_number', label: 'Unit number (e.g. A4)' },
      { name: 'title', label: 'Title (auto-filled for units if left blank)', full: true },
      { name: 'type', label: 'Category', type: 'select', options: opts(PROPERTY_TYPES), required: true },
      { name: 'location', label: "Location (blank = building's location)" },
      { name: 'rent', label: `Monthly rent (${settings.currency})`, type: 'number', required: true },
      { name: 'deposit', label: `Deposit (${settings.currency})`, type: 'number' },
      { name: 'bathrooms', label: 'Bathrooms', type: 'number', step: 1 },
      { name: 'size_sqft', label: 'Size (sq ft)', type: 'number' },
      { name: 'status', label: 'Status', type: 'select', options: opts(PROPERTY_STATUSES), required: true, default: 'Available' },
      { name: 'description', label: 'Description', type: 'textarea' },
    ],
  }), [money, settings.currency, buildings]);

  return (
    <>
      <ResourcePage cfg={cfg} openAdd={openAdd} initialFilters={initialFilters} />
      <PhotoModal target={photoFor} onClose={() => setPhotoFor(null)} />
    </>
  );
}

function PhotoModal({ target, onClose }) {
  const toast = useToast();
  const [property, setProperty] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setProperty(target?.property || null); setError(''); }, [target]);

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      setProperty(await uploadPhoto(property.id, file));
      toast('Photo uploaded');
      target.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api(`/properties/${property.id}/photo`, { method: 'DELETE' });
      setProperty({ ...property, photo: null });
      toast('Photo removed');
      target.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!target} title={`Photo - ${property?.title ?? ''}`} onClose={onClose}
      footer={<button type="button" className="btn btn-ghost" onClick={onClose}>Done</button>}>
      {property && (
        <div className="grid gap-4 pb-2">
          <PropertyImage photo={property.photo} type={property.type} className="h-64 w-full rounded-xl" />
          <p className="text-sm text-slate-500">
            {property.photo ? 'This photo is shown on the public website.' : 'No photo yet. A category illustration is shown instead.'} JPEG, PNG or WebP, up to 5 MB.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <label className={`btn btn-primary cursor-pointer ${busy ? 'pointer-events-none opacity-60' : ''}`}>
              {busy ? 'Working...' : property.photo ? 'Replace photo' : 'Upload photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={onFile} disabled={busy} />
            </label>
            {property.photo && <button type="button" className="btn btn-danger" onClick={remove} disabled={busy}>Remove photo</button>}
          </div>
          <p role="alert" className="min-h-5 text-sm text-red-600">{error}</p>
        </div>
      )}
    </Modal>
  );
}
