import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { PROPERTY_TYPES } from '../lib/constants';
import { useToast } from '../context/ToastContext';
import { FormModal } from '../components/Modal';
import PropertyImage from '../components/PropertyImage';
import Icon from '../components/Icon';

const SECONDS_PER_CARD = 7;

export default function Landing() {
  const toast = useToast();
  const [info, setInfo] = useState({ company_name: 'Real Estate Management System', currency: 'KES' });
  const [properties, setProperties] = useState(null);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('');
  const [enquiry, setEnquiry] = useState(null); // { property } | { property: null }

  useEffect(() => {
    api('/public/info').then(setInfo).catch(() => {});
    api('/public/properties').then(setProperties, (e) => setError(e.message));
  }, []);

  useEffect(() => { document.title = `${info.company_name} - Properties to Let`; }, [info.company_name]);

  const shown = useMemo(
    () => (properties || []).filter((p) => !category || p.type === category),
    [properties, category],
  );
  const counts = useMemo(() => {
    const c = {};
    for (const p of properties || []) c[p.type] = (c[p.type] || 0) + 1;
    return c;
  }, [properties]);

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="absolute inset-x-0 top-0 z-20">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 md:px-8">
          <a href="#top" className="flex items-center gap-2.5 text-white">
            <Icon name="home" className="h-8 w-8" />
            <span className="text-lg font-bold leading-tight">{info.company_name}</span>
          </a>
          <nav className="flex items-center gap-2 text-sm font-semibold text-white">
            <a href="#properties" className="hidden rounded-lg px-3 py-2 hover:bg-white/10 sm:block">Properties</a>
            <a href="#contact" className="hidden rounded-lg px-3 py-2 hover:bg-white/10 sm:block">Contact</a>
            <Link to="/tenant/login" className="btn bg-white text-navy-900 hover:bg-blue-50">Tenant Login</Link>
            <Link to="/login" className="btn border-white/40 text-white hover:bg-white/10">Staff</Link>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section id="top" className="relative overflow-hidden bg-gradient-to-br from-navy-900 via-[#1e4b8f] to-[#4f7fbf] pb-20 pt-32 text-white md:pb-28 md:pt-40">
        <svg viewBox="0 0 1200 200" preserveAspectRatio="xMidYMax slice" className="pointer-events-none absolute inset-x-0 bottom-0 h-40 w-full opacity-20" aria-hidden="true">
          <g fill="#fff">
            <rect x="40" y="80" width="90" height="120" /><rect x="150" y="30" width="70" height="170" /><rect x="240" y="100" width="120" height="100" />
            <rect x="380" y="60" width="60" height="140" /><rect x="460" y="120" width="140" height="80" /><rect x="620" y="40" width="80" height="160" />
            <rect x="720" y="90" width="110" height="110" /><rect x="850" y="20" width="70" height="180" /><rect x="940" y="110" width="120" height="90" />
            <rect x="1080" y="70" width="90" height="130" />
          </g>
        </svg>
        <div className="relative mx-auto max-w-7xl px-4 md:px-8">
          <p className="mb-3 inline-block rounded-full bg-white/15 px-3 py-1 text-sm font-semibold">Homes, shops and offices to let</p>
          <h1 className="max-w-3xl text-4xl font-extrabold leading-tight md:text-6xl">Find your next place to rent</h1>
          <p className="mt-4 max-w-2xl text-lg text-blue-100">
            From bedsitters to mansions, shops and offices. Browse what is available now and send us an enquiry in seconds.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#properties" className="btn bg-white px-5 py-3 text-base text-navy-900 hover:bg-blue-50">Browse properties</a>
            <button onClick={() => setEnquiry({ property: null })} className="btn border-white/50 px-5 py-3 text-base text-white hover:bg-white/10">
              Make an enquiry
            </button>
          </div>
        </div>
      </section>

      {/* Categories */}
      <section className="relative z-10 mx-auto -mt-10 max-w-7xl px-4 md:px-8">
        <div className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-lg ring-1 ring-slate-900/5 sm:grid-cols-4 lg:grid-cols-8">
          {['', ...PROPERTY_TYPES].map((t) => (
            <button key={t || 'all'} onClick={() => setCategory(t)}
              className={`rounded-xl px-3 py-3 text-center text-sm font-semibold transition ${category === t
                ? 'bg-blue-600 text-white shadow' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'}`}>
              <span className="block">{t || 'All'}</span>
              <span className={`text-xs font-normal ${category === t ? 'text-blue-100' : 'text-slate-500'}`}>
                {t ? counts[t] || 0 : properties?.length || 0} available
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Showcase */}
      <section id="properties" className="scroll-mt-4 py-14">
        <div className="mx-auto mb-6 max-w-7xl px-4 md:px-8">
          <h2 className="text-3xl font-bold text-slate-900">Available {category ? category.toLowerCase() : 'properties'}</h2>
          <p className="mt-1 text-slate-600">Hover over a property to pause, then click it to enquire.</p>
        </div>
        {error ? <p className="px-4 text-center text-red-600">{error}</p>
          : !properties ? <p className="text-center text-slate-500">Loading properties...</p>
            : !shown.length ? <p className="px-4 text-center text-slate-500">No {category ? category.toLowerCase() : 'properties'} available right now. Send us an enquiry and we will let you know.</p>
              : <Marquee items={shown} onEnquire={(p) => setEnquiry({ property: p })} />}
      </section>

      {/* Why us */}
      <section className="bg-white py-14">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 sm:grid-cols-3 md:px-8">
          {[
            ['properties', 'Verified listings', 'Every property is inspected by our team before it is listed.'],
            ['customers', 'Tenant support', 'One point of contact for viewings, move-in and maintenance.'],
            ['money', 'Fair terms', 'Clear tenancy terms with no hidden fees. Ask us for details on any property.'],
          ].map(([icon, title, text]) => (
            <div key={title} className="rounded-2xl bg-slate-50 p-6 ring-1 ring-slate-900/5">
              <div className="mb-3 inline-flex rounded-xl bg-blue-600 p-2.5 text-white"><Icon name={icon} className="h-6 w-6" /></div>
              <h3 className="text-lg font-bold">{title}</h3>
              <p className="mt-1 text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Contact */}
      <section id="contact" className="bg-gradient-to-br from-navy-900 to-[#1e4b8f] py-14 text-white">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 md:flex-row md:items-center md:px-8">
          <div>
            <h2 className="text-3xl font-bold">Looking for something specific?</h2>
            <p className="mt-2 text-blue-100">Tell us what you need and our team will get back to you.</p>
          </div>
          <button onClick={() => setEnquiry({ property: null })} className="btn bg-white px-6 py-3 text-base text-navy-900 hover:bg-blue-50">
            Send an enquiry
          </button>
        </div>
      </section>

      <footer className="bg-navy-900 py-6 text-center text-sm text-slate-400">
        &copy; {new Date().getFullYear()} {info.company_name}
      </footer>

      <FormModal open={!!enquiry} onClose={() => setEnquiry(null)} submitLabel="Send enquiry"
        title={enquiry?.property ? `Enquire about ${enquiry.property.title}` : 'Make an enquiry'}
        fields={[
          { name: 'name', label: 'Your name', required: true, autocomplete: 'name' },
          { name: 'phone', label: 'Phone number', type: 'tel', autocomplete: 'tel' },
          { name: 'email', label: 'Email', type: 'email', autocomplete: 'email', full: true },
          { name: 'message', label: 'Message', type: 'textarea',
            default: enquiry?.property ? `Hello, I am interested in ${enquiry.property.title} (${enquiry.property.code}). Is it still available?` : '' },
        ]}
        onSubmit={async (v) => {
          await api('/public/enquiries', { method: 'POST', body: { ...v, property_id: enquiry?.property?.id } });
          toast('Thank you! We will contact you shortly.');
        }} />
    </div>
  );
}

/** Continuously scrolls cards from left to right; pauses on hover/focus. */
function Marquee({ items, onEnquire }) {
  // Repeat short lists so the track is always wider than the screen, then double it for a seamless loop.
  const base = [];
  while (base.length < 8) base.push(...items);
  const track = [...base, ...base];

  return (
    <div className="group relative overflow-hidden motion-reduce:overflow-x-auto">
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-12 bg-gradient-to-r from-slate-50 md:w-24" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-slate-50 md:w-24" />
      <ul className="flex w-max animate-marquee-right gap-6 px-3 py-2 group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused] motion-reduce:animate-none"
        style={{ '--marquee-duration': `${base.length * SECONDS_PER_CARD}s` }}>
        {track.map((p, i) => (
          <li key={`${p.id}-${i}`} aria-hidden={i >= items.length || undefined} className="w-72 shrink-0 sm:w-80">
            <PropertyCard p={p} onEnquire={onEnquire} tabIndex={i >= items.length ? -1 : undefined} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Image-only card: the whole picture is a button that opens the enquiry form. */
function PropertyCard({ p, onEnquire, tabIndex }) {
  return (
    <button type="button" tabIndex={tabIndex} onClick={() => onEnquire(p)} aria-label={`Enquire about ${p.title} (${p.type})`}
      className="group/card relative block w-full overflow-hidden rounded-2xl shadow-md ring-1 ring-slate-900/5 transition hover:-translate-y-1 hover:shadow-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-400">
      <PropertyImage photo={p.photo} type={p.type} className="h-60 w-full transition duration-500 group-hover/card:scale-105" />
      <span className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-slate-800 shadow">{p.type}</span>
      <span className="absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-black/60 to-transparent pb-4 pt-10 opacity-0 transition group-hover/card:opacity-100 group-focus-visible/card:opacity-100">
        <span className="btn btn-primary btn-sm">Enquire</span>
      </span>
    </button>
  );
}
