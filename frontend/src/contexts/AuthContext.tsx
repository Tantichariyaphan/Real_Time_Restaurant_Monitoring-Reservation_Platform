/**
 * AuthContext — global auth state for the entire app.
 * Persists access_token in localStorage.
 * Provides: user, role, token, login(), register(), logout(), loading
 */
import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import type { AuthUser, UserRole } from '../types';
import { API_CONFIG } from '../types';
import { apiPost, apiGet } from '../api/client';

interface LoginPayload {
  email: string;
  password: string;
}

interface RegisterPayload {
  email: string;
  password: string;
  role: UserRole;
  name?: string;
  phone?: string;
  restaurantName?: string;
}

interface AuthResponse {
  access: string;
  refresh: string;
  redirect?: string;
  user: AuthUser;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  role: UserRole | null;
  loading: boolean;
  login: (payload: LoginPayload) => Promise<AuthResponse>;
  register: (payload: RegisterPayload) => Promise<AuthUser>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  // Restore the stored token on first render; loading stays true only while it is validated.
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('access_token'));
  const [loading, setLoading] = useState(() => localStorage.getItem('access_token') !== null);

  // Validate a restored session on mount
  useEffect(() => {
    const stored = localStorage.getItem('access_token');
    if (!stored) return;
    // Validate token by calling /api/auth/me/
    apiGet<AuthUser>(API_CONFIG.ENDPOINTS.AUTH_ME, true)
      .then((data) => setUser(data))
      .catch(() => {
        // Token expired or invalid — clear storage
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        setToken(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const _persist = (authResp: AuthResponse) => {
    localStorage.setItem('access_token', authResp.access);
    localStorage.setItem('refresh_token', authResp.refresh);
    setToken(authResp.access);
    setUser(authResp.user);
  };

  const login = useCallback(async (payload: LoginPayload): Promise<AuthResponse> => {
    const data = await apiPost<AuthResponse>(API_CONFIG.ENDPOINTS.AUTH_LOGIN, payload);
    _persist(data);
    return data;
  }, []);

  const register = useCallback(async (payload: RegisterPayload): Promise<AuthUser> => {
    const data = await apiPost<AuthResponse>(API_CONFIG.ENDPOINTS.AUTH_REGISTER, payload);
    _persist(data);
    return data.user;
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    setToken(null);
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiGet<AuthUser>(API_CONFIG.ENDPOINTS.AUTH_ME, true);
      setUser(data);
    } catch {
      // token expired — don't clear, just silently fail
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        role: user?.role ?? null,
        loading,
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
