import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setUnauthorizedHandler, tokenStore } from '../lib/api';
import { formatMoney } from '../lib/format';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [settings, setSettings] = useState({ currency: 'USD', company_name: '' });
  const [ready, setReady] = useState(false);

  const clear = useCallback(() => {
    tokenStore.clear();
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clear);
    if (!tokenStore.get()) { setReady(true); return; }
    Promise.all([api('/auth/me'), api('/settings')])
      .then(([u, s]) => { setUser(u); setSettings(s); })
      .catch(() => clear())
      .finally(() => setReady(true));
  }, [clear]);

  useEffect(() => {
    document.title = settings.company_name || 'Real Estate Management System';
  }, [settings.company_name]);

  const login = useCallback(async (email, password) => {
    const { token, user: u } = await api('/auth/login', { method: 'POST', body: { email, password } });
    tokenStore.set(token);
    setSettings(await api('/settings'));
    setUser(u);
  }, []);

  const logout = useCallback(() => {
    api('/auth/logout', { method: 'POST' }).catch(() => {});
    clear();
  }, [clear]);

  const value = useMemo(() => ({
    user, settings, setSettings, ready, login, logout,
    money: (n, compact) => formatMoney(n, settings.currency, compact),
  }), [user, settings, ready, login, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
