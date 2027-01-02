import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { AuthTokens } from '../types';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';
const TOKEN_STORAGE_KEY = 'digidoost_tokens';

export function getStoredTokens(): AuthTokens | null {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthTokens) : null;
  } catch {
    return null;
  }
}

export function setStoredTokens(tokens: AuthTokens | null) {
  if (!tokens) localStorage.removeItem(TOKEN_STORAGE_KEY);
  else localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(tokens));
}

export const api = axios.create({
  baseURL: API_BASE,
  timeout: 25_000,
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const tokens = getStoredTokens();
  if (tokens?.accessToken) {
    config.headers.Authorization = `Bearer ${tokens.accessToken}`;
  }
  return config;
});

let refreshingPromise: Promise<AuthTokens | null> | null = null;

export async function refreshAuthTokens(): Promise<AuthTokens | null> {
  const current = getStoredTokens();
  if (!current?.refreshToken) return null;
  try {
    const resp = await axios.post(`${API_BASE}/auth/refresh`, { refreshToken: current.refreshToken });
    const nextTokens = resp.data?.data?.tokens as AuthTokens | undefined;
    if (nextTokens?.accessToken) {
      setStoredTokens(nextTokens);
      return nextTokens;
    }
    return null;
  } catch {
    setStoredTokens(null);
    return null;
  }
}

export async function fetchWithAuth(url: string, init: RequestInit = {}): Promise<Response> {
  const buildHeaders = (accessToken?: string) => {
    const headers = new Headers(init.headers);
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    return headers;
  };

  let tokens = getStoredTokens();
  let resp = await fetch(url, { ...init, headers: buildHeaders(tokens?.accessToken) });

  if (resp.status === 401 && tokens?.refreshToken) {
    refreshingPromise =
      refreshingPromise ??
      refreshAuthTokens().finally(() => {
        refreshingPromise = null;
      });
    tokens = await refreshingPromise;
    if (tokens?.accessToken) {
      resp = await fetch(url, { ...init, headers: buildHeaders(tokens.accessToken) });
    }
  }
  return resp;
}

api.interceptors.response.use(
  (res) => res,
  async (err: AxiosError) => {
    const original = err.config as InternalAxiosRequestConfig & { _retry?: boolean };
    if (err.response?.status === 401 && !original?._retry && !original?.url?.includes('/auth/login')) {
      original._retry = true;
      refreshingPromise =
        refreshingPromise ??
        refreshAuthTokens().finally(() => {
          refreshingPromise = null;
        });
      const updated = await refreshingPromise;
      if (updated?.accessToken) {
        original.headers.Authorization = `Bearer ${updated.accessToken}`;
        return api(original);
      }
    }
    return Promise.reject(err);
  }
);

export function extractApiError(err: unknown): string {
  const axErr = err as AxiosError<{
    error?: {
      message?: string;
      details?: Array<{ path?: string; message?: string }>;
    };
  }>;
  const baseMsg = axErr.response?.data?.error?.message || axErr.message || 'Something went wrong. Please try again.';
  const details = axErr.response?.data?.error?.details;
  if (Array.isArray(details) && details.length > 0) {
    const summary = details
      .slice(0, 2)
      .map((d) => (d.path ? `${d.path}: ${d.message || 'invalid'}` : d.message || 'invalid'))
      .join('; ');
    return `${baseMsg} (${summary})`;
  }
  return baseMsg;
}
