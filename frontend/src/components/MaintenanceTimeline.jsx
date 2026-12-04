import { formatDate } from '../lib/format';
import Badge from './Badge';

export const CATEGORY_STYLE = {
  Water: { icon: <path d="M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11z" />, cls: 'bg-sky-100 text-sky-700' },
  Electricity: { icon: <path d="M13 2 4 14h7l-1 8 9-12h-7z" />, cls: 'bg-amber-100 text-amber-700' },
  Plumbing: { icon: <path d="M4 9h7a3 3 0 0 1 3 3v8M4 5v8M14 20h6M17 20v-3" />, cls: 'bg-emerald-100 text-emerald-700' },
  Other: { icon: <><circle cx="12" cy="12" r="3" /><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" /></>, cls: 'bg-violet-100 text-violet-700' },
};

export function CategoryTag({ category, label }) {
  const s = CATEGORY_STYLE[category] || CATEGORY_STYLE.Other;
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${s.cls}`}>
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{s.icon}</svg>
      {label || category}
    </span>
  );
}

const time = (ts) => {
  const d = new Date(`${ts.replace(' ', 'T')}Z`);
  return `${formatDate(ts)} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
};

/** Comments and status changes on a maintenance request, oldest first. */
export default function MaintenanceTimeline({ updates, viewer = 'staff' }) {
  return (
    <ol className="relative space-y-3 border-l-2 border-slate-200 pl-5">
      {updates.map((u) => {
        const mine = u.author_type === viewer;
        return (
          <li key={u.id} className="relative">
            <span className={`absolute -left-[27px] top-1.5 h-3 w-3 rounded-full ring-4 ring-white ${u.author_type === 'tenant' ? 'bg-blue-500' : 'bg-slate-500'}`} />
            <div className={`rounded-lg px-3 py-2 text-sm ${mine ? 'bg-blue-50' : 'bg-slate-50'}`}>
              <div className="mb-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                <span className="font-semibold text-slate-700">{u.author_type === 'staff' ? `${u.author_name || 'Staff'} (management)` : u.author_name || 'Tenant'}</span>
                <span>{time(u.created_at)}</span>
                {u.status && <Badge value={u.status} />}
              </div>
              {u.message && <p className="whitespace-pre-wrap text-slate-800">{u.message}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
