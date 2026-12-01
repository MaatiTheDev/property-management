import { photoUrl } from '../lib/api';

const GRADIENTS = {
  Bedsitter: 'from-teal-500 to-cyan-700',
  'One Bedroom': 'from-blue-500 to-indigo-700',
  'Two Bedroom': 'from-emerald-500 to-green-700',
  'Three Bedroom': 'from-amber-400 to-orange-600',
  Shop: 'from-pink-500 to-rose-700',
  Office: 'from-violet-500 to-purple-700',
  Mansion: 'from-red-500 to-rose-800',
};

function Illustration({ type }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, strokeLinejoin: 'round', strokeLinecap: 'round' };
  if (type === 'Shop') {
    return <g {...common}><path d="M20 40h80l-6-16H26z" /><path d="M24 40v44h72V40" /><path d="M48 84V60h24v24" /><path d="M20 40c0 7 7 10 13 10s13-3 13-10c0 7 7 10 14 10s14-3 14-10c0 7 7 10 13 10s13-3 13-10" /></g>;
  }
  if (type === 'Office') {
    return <g {...common}><path d="M34 88V20h52v68" /><path d="M24 88h72" />{[30, 44, 58, 72].map((y) => <path key={y} d={`M44 ${y}h8M68 ${y}h8`} />)}</g>;
  }
  if (type === 'Mansion') {
    return <g {...common}><path d="M14 88V50l46-28 46 28v38" /><path d="M8 54 60 22l52 32" /><path d="M50 88V66h20v22" /><path d="M24 60h12v10H24zM84 60h12v10H84z" /><path d="M8 88h104" /></g>;
  }
  // Residential units
  const rooms = { Bedsitter: 1, 'One Bedroom': 1, 'Two Bedroom': 2, 'Three Bedroom': 3 }[type] || 1;
  return (
    <g {...common}>
      <path d="M22 88V44l38-26 38 26v44" /><path d="M14 50 60 18l46 32" /><path d="M14 88h92" />
      <path d="M52 88V68h16v20" />
      {Array.from({ length: rooms }).map((_, i) => <rect key={i} x={32 + i * 20 - (rooms - 1) * 10 + 18} y="46" width="12" height="10" />)}
    </g>
  );
}

/** A property's photo, or a category illustration when there is none. */
export default function PropertyImage({ photo, type, className = '' }) {
  const src = photoUrl(photo);
  if (src) return <img src={src} alt="" loading="lazy" className={`object-cover ${className}`} />;
  return (
    <div className={`flex items-center justify-center bg-gradient-to-br text-white/85 ${GRADIENTS[type] || 'from-slate-400 to-slate-600'} ${className}`}>
      <svg viewBox="0 0 120 100" className="h-3/5 max-h-28 w-auto" aria-hidden="true"><Illustration type={type} /></svg>
    </div>
  );
}
