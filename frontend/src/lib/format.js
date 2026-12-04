export function formatMoney(n, currency = 'USD', compact = false) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency', currency,
      maximumFractionDigits: compact ? 1 : 0, notation: compact ? 'compact' : 'standard',
    }).format(n || 0);
  } catch {
    return `${currency} ${Number(n || 0).toLocaleString()}`;
  }
}

export const formatNumber = (n) => Number(n || 0).toLocaleString();

// "YYYY-MM-DD" is a calendar date; "YYYY-MM-DD HH:MM:SS" from SQLite is UTC.
export function formatDate(d) {
  if (!d) return '';
  return new Date(d.length === 10 ? `${d}T00:00` : `${d.replace(' ', 'T')}Z`).toLocaleDateString();
}

export const today = () => localToday();

/** "2026-12" -> "Dec 2026" */
export function formatPeriod(p) {
  if (!p) return '';
  return new Date(`${p}-01T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

/** "Roysambu Heights A2" for units in a building, otherwise the property title. */
export const unitLabel = (r) => (r.building_name && r.unit_number ? `${r.building_name} ${r.unit_number}` : r.property_title ?? r.title);

/** The last `n` months as [["2026-12","Dec 2026"], ...], newest first. */
export function recentPeriods(n = 12) {
  const out = [];
  const d = new Date();
  d.setDate(1);
  for (let i = 0; i < n; i++) {
    const p = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    out.push([p, formatPeriod(p)]);
    d.setMonth(d.getMonth() - 1);
  }
  return out;
}

/** Local date (not UTC) as YYYY-MM-DD. */
export const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
