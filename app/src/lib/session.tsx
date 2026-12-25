import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { findServer, login as apiLogin, normalizeServer, type Session } from './frigate';

const KEY = 'vigilancia.session';

type SessionState = {
  ready: boolean;
  session: Session | null;
  signIn: (server: string, user: string, password: string) => Promise<void>;
  refresh: () => Promise<Session | null>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then(async (raw) => {
        if (!raw) return;
        const saved = JSON.parse(raw) as Session;
        const server = await findServer(saved.server);
        const next = { ...saved, server };
        setSession(next);
        if (server !== saved.server) await SecureStore.setItemAsync(KEY, JSON.stringify(next));
      })
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, []);

  const save = useCallback(async (next: Session | null) => {
    setSession(next);
    if (next) await SecureStore.setItemAsync(KEY, JSON.stringify(next));
    else await SecureStore.deleteItemAsync(KEY);
  }, []);

  const signIn = useCallback(
    async (rawServer: string, user: string, password: string) => {
      const server = await findServer(normalizeServer(rawServer));
      const token = await apiLogin(server, user.trim(), password);
      await save({ server, user: user.trim(), password, token });
    },
    [save],
  );

  // Vuelve a entrar con la clave guardada cuando el token vence.
  const refresh = useCallback(async () => {
    if (!session) return null;
    const token = await apiLogin(session.server, session.user, session.password);
    const next = { ...session, token };
    await save(next);
    return next;
  }, [session, save]);

  const signOut = useCallback(async () => {
    if (session) {
      fetch(`${session.server}/api/logout`, { credentials: 'include' }).catch(() => undefined);
    }
    await save(null);
  }, [session, save]);

  const value = useMemo(
    () => ({ ready, session, signIn, refresh, signOut }),
    [ready, session, signIn, refresh, signOut],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession fuera de SessionProvider');
  return ctx;
}
