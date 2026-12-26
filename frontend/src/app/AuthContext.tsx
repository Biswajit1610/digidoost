import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getStoredTokens, setStoredTokens } from '../services/api';
import { AuthTokens, AuthUser } from '../types';
import { useTheme } from './ThemeContext';
import { clearOfflineVault, getPendingOfflineTaps, removeOfflineTap } from '../utils/offlineVault';
import i18n from '../i18n';

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  setAuthSession: (user: AuthUser, tokens: AuthTokens) => void;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const { setTheme } = useTheme();

  const applyUserPreferences = useCallback(
    (u: AuthUser) => {
      // Respect user's explicit device choice in localStorage first so refresh NEVER reverts theme/language!
      const localTheme = localStorage.getItem('digidoost_theme');
      if (localTheme === 'dark' || localTheme === 'light') {
        setTheme(localTheme);
        if (u.preferences?.theme && u.preferences.theme !== localTheme) {
          void api.patch('/users/preferences', { theme: localTheme }).catch(() => undefined);
        }
      } else if (u.preferences?.theme === 'dark' || u.preferences?.theme === 'light') {
        setTheme(u.preferences.theme);
      }

      const localLocale = localStorage.getItem('digidoost_locale');
      if (localLocale === 'en' || localLocale === 'bn' || localLocale === 'hi') {
        if (!i18n.language.startsWith(localLocale)) {
          void i18n.changeLanguage(localLocale);
        }
        if (u.preferences?.locale && u.preferences.locale !== localLocale) {
          void api.patch('/users/preferences', { locale: localLocale }).catch(() => undefined);
        }
      } else if (u.preferences?.locale) {
        localStorage.setItem('digidoost_locale', u.preferences.locale);
        void i18n.changeLanguage(u.preferences.locale);
      }
    },
    [setTheme]
  );

  const refreshUser = useCallback(async () => {
    const tokens = getStoredTokens();
    if (!tokens?.accessToken) {
      setUser(null);
      setIsLoading(false);
      return;
    }
    try {
      const res = await api.get('/users/me');
      const loadedUser = res.data.data.user as AuthUser;
      setUser(loadedUser);
      applyUserPreferences(loadedUser);
    } catch {
      setStoredTokens(null);
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, [applyUserPreferences]);

  useEffect(() => {
    void refreshUser();
    const syncOfflineQueue = async () => {
      if (!navigator.onLine) return;
      const queued = await getPendingOfflineTaps();
      for (const act of queued) {
        try {
          await api.post(act.endpoint, act.payload);
          await removeOfflineTap(act.id);
        } catch {
          // retain until next sync if server unavailable
        }
      }
    };
    window.addEventListener('online', syncOfflineQueue);
    return () => window.removeEventListener('online', syncOfflineQueue);
    // Bootstrap user session once on mount; manual refreshUser() handles profile/onboarding updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setAuthSession = useCallback(
    (nextUser: AuthUser, tokens: AuthTokens) => {
      setStoredTokens(tokens);
      setUser(nextUser);
      applyUserPreferences(nextUser);
    },
    [applyUserPreferences]
  );

  const logout = useCallback(async () => {
    const tokens = getStoredTokens();
    try {
      if (tokens?.accessToken) {
        await api.post('/auth/logout', { refreshToken: tokens.refreshToken });
      }
    } catch {
      // ignore logout error
    } finally {
      await clearOfflineVault();
      setStoredTokens(null);
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: Boolean(user),
        setAuthSession,
        refreshUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
