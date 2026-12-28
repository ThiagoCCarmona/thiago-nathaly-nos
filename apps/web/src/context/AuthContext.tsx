import {
  authUserSchema,
  type AuthUser,
  type LoginRequest,
} from '@nos/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ApiError, apiFetch } from '../lib/api';

export interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (creds: LoginRequest) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthResponse {
  user: AuthUser;
}

function parseUserPayload(payload: unknown): AuthUser | null {
  if (!payload || typeof payload !== 'object' || !('user' in payload)) {
    return null;
  }
  const result = authUserSchema.safeParse((payload as AuthResponse).user);
  return result.success ? result.data : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const payload = await apiFetch<unknown>('/api/auth/me', {
        method: 'GET',
      });
      setUser(parseUserPayload(payload));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setUser(null);
        return;
      }
      setUser(null);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadSession() {
      try {
        const payload = await apiFetch<unknown>('/api/auth/me', {
          method: 'GET',
        });
        if (active) {
          setUser(parseUserPayload(payload));
        }
      } catch {
        if (active) {
          setUser(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadSession();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (creds: LoginRequest): Promise<AuthUser> => {
    const payload = await apiFetch<unknown>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(creds),
    });
    const parsedUser = parseUserPayload(payload);
    if (!parsedUser) {
      throw new ApiError(500, 'Resposta de autenticação inválida');
    }
    setUser(parsedUser);
    return parsedUser;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
      setUser(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setUser(null);
        return;
      }
      throw error;
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, login, logout, refresh }),
    [user, loading, login, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de <AuthProvider>');
  }
  return ctx;
}
