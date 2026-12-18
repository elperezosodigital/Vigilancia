import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { AuthError, loadSetup, type FrigateSetup } from './frigate';
import { useConnection } from './connection';
import { useSession } from './session';

// Cámaras, grupos y permisos del usuario, compartidos por todas las pantallas.
type SetupState = {
  setup: FrigateSetup | null;
  error: string | null;
  reload: () => Promise<void>;
};

const SetupContext = createContext<SetupState | null>(null);

export function SetupProvider({ children }: { children: ReactNode }) {
  const { session, refresh } = useSession();
  const { report } = useConnection();
  const [setup, setSetup] = useState<FrigateSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const triedRefresh = useRef(false);

  const reload = useCallback(async () => {
    if (!session) {
      setSetup(null);
      return;
    }
    setError(null);
    try {
      setSetup(await loadSetup(session));
      triedRefresh.current = false;
      report(true);
    } catch (e) {
      if (e instanceof AuthError && !triedRefresh.current) {
        triedRefresh.current = true;
        try {
          await refresh(); // cambia la sesión y vuelve a cargar solo
          return;
        } catch {
          // cae al error de abajo
        }
      }
      if (!(e instanceof AuthError)) report(false);
      setError(e instanceof AuthError ? 'La sesión venció. Volvé a entrar.' : 'No hay conexión con el server.');
    }
  }, [session, refresh, report]);

  useEffect(() => {
    reload();
  }, [reload]);

  const value = useMemo(() => ({ setup, error, reload }), [setup, error, reload]);
  return <SetupContext.Provider value={value}>{children}</SetupContext.Provider>;
}

export function useSetup(): SetupState {
  const ctx = useContext(SetupContext);
  if (!ctx) throw new Error('useSetup fuera de SetupProvider');
  return ctx;
}
