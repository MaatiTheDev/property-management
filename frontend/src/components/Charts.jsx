import { formatNumber } from '../lib/format';

const Empty = ({ children = 'No data yet' }) => <p className="py-7 text-center text-slate-500">{children}</p>;

export function BarChart({ items, format = formatNumber }) {
  if (!items.length) return <Empty />;
  const W = 420, H = 220, pad = { t: 24, b: 30, l: 10, r: 10 };
  const max = Math.max(...items.map((i) => i.value), 1);
  const slot = (W - pad.l - pad.r) / items.length;
  const bw = Math.min(56, slot * 0.6);
  const ih = H - pad.t - pad.b;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full text-xs" role="img">
      <line x1={pad.l} x2={W - pad.r} y1={pad.t + ih} y2={pad.t + ih} stroke="#e2e8f0" />
      {items.map((it, i) => {
        const h = (it.value / max) * ih;
        const x = pad.l + slot * i + (slot - bw) / 2;
        const y = pad.t + ih - h;
        return (
          <g key={it.label}>
            <rect x={x} y={y} width={bw} height={h} rx="3" fill={it.color}><title>{`${it.label}: ${format(it.value)}`}</title></rect>
            <text x={x + bw / 2} y={y - 6} textAnchor="middle" className="fill-slate-900 font-semibold">{format(it.value)}</text>
            <text x={x + bw / 2} y={H - 10} textAnchor="middle" className="fill-slate-500">{it.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function GroupedBarChart({ rows, series, format }) {
  if (!rows.length) return <Empty>No completed deals in this period</Empty>;
  const W = 640, H = 240, pad = { t: 20, b: 30, l: 60, r: 10 };
  const max = Math.max(...rows.flatMap((r) => series.map((s) => r[s.key])), 1);
  const ih = H - pad.t - pad.b;
  const slot = (W - pad.l - pad.r) / rows.length;
  const bw = Math.min(28, (slot * 0.7) / series.length);
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full text-[11px]" role="img">
        {[0, 0.5, 1].map((f) => {
          const y = pad.t + ih - f * ih;
          return (
            <g key={f}>
              <line x1={pad.l} x2={W - pad.r} y1={y} y2={y} stroke="#e2e8f0" />
              <text x={pad.l - 6} y={y + 4} textAnchor="end" className="fill-slate-500">{format(max * f, true)}</text>
            </g>
          );
        })}
        {rows.map((r, i) => {
          const x0 = pad.l + slot * i + (slot - bw * series.length) / 2;
          return (
            <g key={r.month}>
              {series.map((s, j) => {
                const h = (r[s.key] / max) * ih;
                return (
                  <rect key={s.key} x={x0 + j * bw} y={pad.t + ih - h} width={bw - 2} height={h} rx="2" fill={s.color}>
                    <title>{`${r.month} ${s.label}: ${format(r[s.key])}`}</title>
                  </rect>
                );
              })}
              <text x={pad.l + slot * i + slot / 2} y={H - 10} textAnchor="middle" className="fill-slate-500">{r.month}</text>
            </g>
          );
        })}
      </svg>
      <Legend items={series} className="mt-2 flex justify-center gap-5" />
    </>
  );
}

export function DonutChart({ items, centerLabel }) {
  const total = items.reduce((s, i) => s + i.value, 0);
  const r = 70, c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="flex flex-wrap items-center justify-center gap-6">
      <svg viewBox="0 0 180 180" className="h-44 w-44" role="img">
        {total ? items.filter((i) => i.value).map((it) => {
          const len = (it.value / total) * c;
          const el = (
            <circle key={it.label} cx="90" cy="90" r={r} fill="none" stroke={it.color} strokeWidth="28"
              strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 90 90)">
              <title>{`${it.label}: ${it.value}`}</title>
            </circle>
          );
          offset += len;
          return el;
        }) : <circle cx="90" cy="90" r={r} fill="none" stroke="#e2e8f0" strokeWidth="28" />}
        <text x="90" y="90" textAnchor="middle" className="fill-slate-900 text-[28px] font-bold">{total}</text>
        <text x="90" y="110" textAnchor="middle" className="fill-slate-500 text-[13px]">{centerLabel}</text>
      </svg>
      <Legend items={items} showValue className="grid gap-2.5" />
    </div>
  );
}

function Legend({ items, showValue, className }) {
  return (
    <ul className={className}>
      {items.map((it) => (
        <li key={it.label} className="flex items-center gap-2 text-sm">
          <i className="inline-block h-3.5 w-3.5 rounded-full" style={{ background: it.color }} />
          {it.label}{showValue && <> - <strong>{it.value}</strong></>}
        </li>
      ))}
    </ul>
  );
}
