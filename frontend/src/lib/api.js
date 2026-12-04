export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:4000/api').replace(/\/$/, '');

/**
 * An API client with its own stored token. Staff and tenants use separate clients
 * (and separate tokens), so signing in to one never affects the other.
 */
function makeClient({ tokenKey, loginPath }) {
  const tokenStore = {
    get() { try { return localStorage.getItem(tokenKey); } catch { return null; } },
    set(t) { try { localStorage.setItem(tokenKey, t); } catch { /* ignore */ } },
    clear() { try { localStorage.removeItem(tokenKey); } catch { /* ignore */ } },
  };
  let onUnauthorized = () => {};

  async function api(path, { method = 'GET', body } = {}) {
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
    if (res.status === 401 && path !== loginPath) {
      onUnauthorized();
      throw new Error('Your session has expired. Please log in again.');
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  return { api, tokenStore, setUnauthorizedHandler: (fn) => { onUnauthorized = fn; } };
}

const staff = makeClient({ tokenKey: 'pms_token', loginPath: '/auth/login' });
export const { api, tokenStore, setUnauthorizedHandler } = staff;

export const tenantClient = makeClient({ tokenKey: 'pms_tenant_token', loginPath: '/tenant/login' });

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
