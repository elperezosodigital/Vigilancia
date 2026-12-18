import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { fetchReviews } from './frigate';
import { useSession } from './session';

// Cuántas alertas de las últimas 24 horas falta revisar (el número rojo de "Revisar").
type UnreadState = { count: number; refresh: () => Promise<void> };
const UnreadContext = createContext<UnreadState | null>(null);
const EVERY_MS = 60000;

export function UnreadProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    if (!session) return;
    try {
      const items = await fetchReviews(session, {
        severity: 'alert',
        reviewed: 0,
        after: Date.now() / 1000 - 24 * 3600,
        limit: 100,
      });
      setCount(items.length);
    } catch {
      // sin conexión: se deja el número anterior
    }
  }, [session]);

  useEffect(() => {
    refresh();
    let timer: ReturnType<typeof setInterval> | null = setInterval(refresh, EVERY_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (timer) clearInterval(timer);
      timer = null;
      if (s === 'active') {
        refresh();
        timer = setInterval(refresh, EVERY_MS);
      }
    });
    return () => {
      if (timer) clearInterval(timer);
      sub.remove();
    };
  }, [refresh]);

  const value = useMemo(() => ({ count, refresh }), [count, refresh]);
  return <UnreadContext.Provider value={value}>{children}</UnreadContext.Provider>;
}

export function useUnread(): UnreadState {
  const ctx = useContext(UnreadContext);
  if (!ctx) throw new Error('useUnread fuera de UnreadProvider');
  return ctx;
}
