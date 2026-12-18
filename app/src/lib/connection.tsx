import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';

import { ping } from './frigate';
import { useSession } from './session';
import { colors } from './theme';

// Sabe si el server está al alcance. Sin Tailscale encendido en el teléfono la app
// no ve nada, así que en vez de mostrar cámaras en negro se avisa con un cartel.
type ConnectionState = {
  online: boolean;
  checking: boolean;
  report: (ok: boolean) => void; // las pantallas avisan si un pedido anduvo o falló
  check: () => Promise<void>;
};

const ConnectionContext = createContext<ConnectionState | null>(null);
const OK_EVERY_MS = 60000;
const OFFLINE_EVERY_MS = 5000;

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const [online, setOnline] = useState(true);
  const [checking, setChecking] = useState(false);
  const busy = useRef(false);

  const check = useCallback(async () => {
    if (!session || busy.current) return;
    busy.current = true;
    setChecking(true);
    const ok = await ping(session);
    busy.current = false;
    setChecking(false);
    setOnline(ok);
  }, [session]);

  const report = useCallback(
    (ok: boolean) => {
      if (ok) setOnline(true);
      else check();
    },
    [check],
  );

  // Revisa seguido mientras no hay conexión (para que vuelva sola) y de vez en cuando si la hay.
  useEffect(() => {
    if (!session) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer) clearInterval(timer);
      timer = setInterval(check, online ? OK_EVERY_MS : OFFLINE_EVERY_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    start();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        check();
        start();
      } else stop();
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [session, online, check]);

  const value = useMemo(() => ({ online, checking, report, check }), [online, checking, report, check]);
  return <ConnectionContext.Provider value={value}>{children}</ConnectionContext.Provider>;
}

export function useConnection(): ConnectionState {
  const ctx = useContext(ConnectionContext);
  if (!ctx) throw new Error('useConnection fuera de ConnectionProvider');
  return ctx;
}

export function OfflineBanner() {
  const { online, checking, check } = useConnection();
  if (online) return null;
  return (
    <View style={styles.banner}>
      <View style={styles.flex}>
        <Text style={styles.title}>Sin conexión con el server</Text>
        <Text style={styles.text}>Revisá que Tailscale esté encendido en este teléfono. Se reintenta solo.</Text>
      </View>
      <Pressable onPress={check} hitSlop={8} disabled={checking}>
        <Text style={styles.retry}>{checking ? '…' : 'Reintentar'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#5A1D1D',
    borderBottomWidth: 1,
    borderBottomColor: colors.danger,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  flex: { flex: 1 },
  title: { color: colors.text, fontWeight: '700', fontSize: 14 },
  text: { color: colors.text, opacity: 0.85, fontSize: 12, marginTop: 2 },
  retry: { color: colors.accent, fontWeight: '700' },
});
