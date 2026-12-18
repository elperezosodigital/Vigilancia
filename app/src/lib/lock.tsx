import * as LocalAuthentication from 'expo-local-authentication';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { getPref, setPref } from './prefs';
import { brand, colors, fonts } from './theme';

// Bloqueo con Face ID, Touch ID o huella. Si está activado, la app pide la cara o el
// dedo al abrir y al volver después de un rato en segundo plano.
const RELOCK_AFTER_MS = 30000;

type LockState = {
  enabled: boolean;
  available: boolean;
  setEnabled: (on: boolean) => Promise<boolean>;
};

const LockContext = createContext<LockState | null>(null);

export function LockProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [enabled, setEnabledState] = useState(false);
  const [available, setAvailable] = useState(false);
  const [locked, setLocked] = useState(false);
  const hiddenAt = useRef<number | null>(null);
  const prompting = useRef(false);

  useEffect(() => {
    (async () => {
      const [on, hw, enrolled] = await Promise.all([
        getPref('lock', false),
        LocalAuthentication.hasHardwareAsync().catch(() => false),
        LocalAuthentication.isEnrolledAsync().catch(() => false),
      ]);
      setAvailable(hw && enrolled);
      setEnabledState(on);
      setLocked(on);
      setLoaded(true);
    })();
  }, []);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      const r = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Abrir Vigilancia',
        cancelLabel: 'Cancelar',
        fallbackLabel: 'Usar código',
      });
      if (r.success) setLocked(false);
    } finally {
      prompting.current = false;
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') hiddenAt.current = Date.now();
      if (s === 'active' && hiddenAt.current && Date.now() - hiddenAt.current > RELOCK_AFTER_MS) setLocked(true);
      if (s === 'active') hiddenAt.current = null;
    });
    return () => sub.remove();
  }, [enabled]);

  useEffect(() => {
    if (locked) unlock();
  }, [locked, unlock]);

  const setEnabled = useCallback(async (on: boolean) => {
    // Se confirma con la cara o el dedo antes de cambiarlo.
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage: on ? 'Activar bloqueo' : 'Quitar bloqueo',
    });
    if (!r.success) return false;
    await setPref('lock', on);
    setEnabledState(on);
    return true;
  }, []);

  const value = useMemo(() => ({ enabled, available, setEnabled }), [enabled, available, setEnabled]);

  if (!loaded) return null;
  return (
    <LockContext.Provider value={value}>
      {children}
      {enabled && locked ? (
        <View style={[StyleSheet.absoluteFill, styles.cover]}>
          <Image source={require('../../assets/marca/mascota-192.png')} style={styles.mascot} />
          <Text style={styles.title}>VIGILANCIA</Text>
          <Pressable style={styles.button} onPress={unlock}>
            <Text style={styles.buttonText}>Desbloquear</Text>
          </Pressable>
        </View>
      ) : null}
    </LockContext.Provider>
  );
}

export function useLock(): LockState {
  const ctx = useContext(LockContext);
  if (!ctx) throw new Error('useLock fuera de LockProvider');
  return ctx;
}

const styles = StyleSheet.create({
  cover: { backgroundColor: brand.verdeNoche, alignItems: 'center', justifyContent: 'center', gap: 14, zIndex: 100 },
  mascot: { width: 150, height: 150, resizeMode: 'contain' },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 26 },
  button: { backgroundColor: colors.accent, borderRadius: 12, paddingHorizontal: 28, paddingVertical: 14, marginTop: 8 },
  buttonText: { color: colors.onAccent, fontWeight: '800', fontSize: 16 },
});
