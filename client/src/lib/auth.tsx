import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'RRHH' | 'SUPERVISOR' | 'EMPLEADO';
  roleName: string;
  permissions: string[];
  employeeId: string | null;
  sectorIds: string[] | null;
  position: string | null;
  avatarColor: string;
}
export interface Session {
  user: SessionUser;
  company: { id: string; name: string; timezone: string; plan: string };
  demoTools: boolean;
}

interface AuthCtx {
  session: Session | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<Session>;
  switchTo: (email: string) => Promise<Session>;
  logout: () => Promise<void>;
  can: (perm: string) => boolean;
}

const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  useEffect(() => {
    api
      .get<Session>('/auth/me')
      .then(setSession)
      .catch(() => setSession(null))
      .finally(() => setLoading(false));
    const onUnauth = () => setSession(null);
    window.addEventListener('gf:unauthorized', onUnauth);
    return () => window.removeEventListener('gf:unauthorized', onUnauth);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const s = await api.post<Session>('/auth/login', { email, password });
    qc.clear();
    setSession(s);
    return s;
  }, [qc]);
  const switchTo = useCallback(async (email: string) => {
    const s = await api.post<Session>('/auth/demo-switch', { email });
    qc.clear();
    setSession(s);
    return s;
  }, [qc]);
  const logout = useCallback(async () => {
    await api.post('/auth/logout');
    qc.clear();
    setSession(null);
  }, [qc]);
  const can = useCallback((perm: string) => !!session?.user.permissions.includes(perm), [session]);

  return <Ctx.Provider value={{ session, loading, login, switchTo, logout, can }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
