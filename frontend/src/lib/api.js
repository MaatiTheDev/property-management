export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:4000/api').replace(/\/$/, '');

const TOKEN_KEY = 'pms_token';

export const tokenStore = {
  get() { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set(t) { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* ignore */ } },
  clear() { try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } },
};

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export async function api(path, { method = 'GET', body } = {}) {
  const token = tokenStore.get();
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(`Cannot reach the server at ${API_URL}. Is the backend running?`);
  }
  if (res.status === 401 && path !== '/auth/login') {
    onUnauthorized();
    throw new Error('Your session has expired. Please log in again.');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/** Base URL for files served by the backend (e.g. property photos). */
export const ASSET_URL = API_URL.replace(/\/api$/, '');
export const photoUrl = (name) => (name ? `${ASSET_URL}/uploads/${encodeURIComponent(name)}` : null);

/** Upload a property photo as the raw request body. */
export async function uploadPhoto(propertyId, file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP image');
  if (file.size > 5 * 1024 * 1024) throw new Error('Image is too large (max 5 MB)');
  let res;
  try {
    res = await fetch(`${API_URL}/properties/${propertyId}/photo`, {
      method: 'POST',
      headers: { 'Content-Type': file.type, Authorization: `Bearer ${tokenStore.get()}` },
      body: file,
    });
  } catch {
    throw new Error(`Cannot reach the server at ${API_URL}. Is the backend running?`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
  return data;
}
