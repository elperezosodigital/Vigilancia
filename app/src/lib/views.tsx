import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { getPref, setPref } from './prefs';

// Mosaicos guardados (selecciones de cámaras con nombre, solo en este teléfono),
// rotación automática entre pestañas y modo pantalla fija (tablet en la pared).

export type SavedView = { name: string; cameras: string[] };

type ViewsState = {
  views: SavedView[];
  saveView: (view: SavedView, previousName?: string) => Promise<void>;
  deleteView: (name: string) => Promise<void>;
  rotateSeconds: number; // 0 = sin rotación
  setRotateSeconds: (s: number) => void;
  kiosk: boolean;
  setKiosk: (on: boolean) => void;
};

const ViewsContext = createContext<ViewsState | null>(null);

export function ViewsProvider({ children }: { children: ReactNode }) {
  const [views, setViews] = useState<SavedView[]>([]);
  const [rotateSeconds, setRotate] = useState(0);
  const [kiosk, setKioskState] = useState(false);

  useEffect(() => {
    getPref<SavedView[]>('views', []).then(setViews);
    getPref('rotateSeconds', 0).then(setRotate);
    getPref('kiosk', false).then(setKioskState);
  }, []);

  // En modo pantalla fija la pantalla no se apaga.
  useEffect(() => {
    if (kiosk) activateKeepAwakeAsync('kiosk').catch(() => undefined);
    else deactivateKeepAwake('kiosk').catch(() => undefined);
  }, [kiosk]);

  const saveView = useCallback(async (view: SavedView, previousName?: string) => {
    setViews((vs) => {
      const rest = vs.filter((v) => v.name !== (previousName ?? view.name) && v.name !== view.name);
      const next = [...rest, view];
      setPref('views', next);
      return next;
    });
  }, []);

  const deleteView = useCallback(async (name: string) => {
    setViews((vs) => {
      const next = vs.filter((v) => v.name !== name);
      setPref('views', next);
      return next;
    });
  }, []);

  const setRotateSeconds = useCallback((s: number) => {
    setRotate(s);
    setPref('rotateSeconds', s);
  }, []);

  const setKiosk = useCallback((on: boolean) => {
    setKioskState(on);
    setPref('kiosk', on);
  }, []);

  const value = useMemo(
    () => ({ views, saveView, deleteView, rotateSeconds, setRotateSeconds, kiosk, setKiosk }),
    [views, saveView, deleteView, rotateSeconds, setRotateSeconds, kiosk, setKiosk],
  );
  return <ViewsContext.Provider value={value}>{children}</ViewsContext.Provider>;
}

export function useViews(): ViewsState {
  const ctx = useContext(ViewsContext);
  if (!ctx) throw new Error('useViews fuera de ViewsProvider');
  return ctx;
}
