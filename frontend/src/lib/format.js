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

export const today = () => new Date().toISOString().slice(0, 10);
