import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { timeText } from './format';
import { fetchReviews, labelName, type ReviewItem } from './frigate';
import { useSession } from './session';
import { useSetup } from './setup';

// Pasa la última alerta al widget de iPhone (si el teléfono lo tiene puesto).
function updateWidget(latest: ReviewItem | undefined, pending: number, cameraLabel: (n: string) => string) {
  if (Platform.OS !== 'ios') return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { UltimaAlerta } = require('../widgets/UltimaAlerta') as typeof import('../widgets/UltimaAlerta');
    const objs = latest?.data?.objects ?? [];
    UltimaAlerta.updateSnapshot(
      latest
        ? {
            title: `${objs.length ? objs.map(labelName).join(', ') : 'Movimiento'} en ${cameraLabel(latest.camera)}`,
            when: timeText(latest.start_time),
            pending,
          }
        : { title: 'Sin alertas en 24 h', when: timeText(Date.now() / 1000), pending },
    );
  } catch {
    // sin widget en esta versión
  }
}

// Cuántas alertas de las últimas 24 horas falta revisar (el número rojo de "Revisar").
type UnreadState = { count: number; refresh: () => Promise<void> };
const UnreadContext = createContext<UnreadState | null>(null);
const EVERY_MS = 60000;

export function UnreadProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const [count, setCount] = useState(0);
  const { setup } = useSetup();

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
      updateWidget(items[0], items.length, (n) => setup?.cameras.find((c) => c.name === n)?.label ?? n);
    } catch {
      // sin conexión: se deja el número anterior
    }
  }, [session, setup]);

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
