import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { tenantClient } from '../lib/api';
import { formatMoney } from '../lib/format';

const { api, tokenStore, setUnauthorizedHandler } = tenantClient;
const TenantAuthContext = createContext(null);

export function TenantAuthProvider({ children }) {
  const [me, setMe] = useState(null);
  const [ready, setReady] = useState(false);

  const clear = useCallback(() => { tokenStore.clear(); setMe(null); }, []);
  const refresh = useCallback(() => api('/tenant/me').then(setMe), []);

  useEffect(() => {
    setUnauthorizedHandler(clear);
    if (!tokenStore.get()) { setReady(true); return; }
    refresh().catch(clear).finally(() => setReady(true));
  }, [clear, refresh]);

  const login = useCallback(async (loginId, password) => {
    const { token } = await api('/tenant/login', { method: 'POST', body: { login: loginId, password } });
    tokenStore.set(token);
    await refresh();
  }, [refresh]);

  const logout = useCallback(() => {
    api('/tenant/logout', { method: 'POST' }).catch(() => {});
    clear();
  }, [clear]);

  const value = useMemo(() => ({
    me, ready, login, logout, refresh, api,
    money: (n) => formatMoney(n, me?.currency || 'KES'),
  }), [me, ready, login, logout, refresh]);

  return <TenantAuthContext.Provider value={value}>{children}</TenantAuthContext.Provider>;
}

export const useTenant = () => useContext(TenantAuthContext);
