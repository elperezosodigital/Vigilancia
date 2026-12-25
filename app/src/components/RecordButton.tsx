import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text } from 'react-native';

import { type Session } from '../lib/frigate';
import { fetchRecordings, setRecording } from '../lib/grabar';
import { colors } from '../lib/theme';

// Graba en el server la cámara que se está mirando. Sigue grabando aunque se
// cierre la app; el server corta solo a los 30 minutos.
export function RecordButton({ session, camera }: { session: Session; camera: string }) {
  const [since, setSince] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now() / 1000);

  const refresh = useCallback(async () => {
    try {
      const r = await fetchRecordings(session);
      setSince(r.active.find((a) => a.camera === camera)?.since ?? null);
    } catch {
      // sin conexión: el botón queda como estaba
    }
  }, [session, camera]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    if (since === null) return;
    const t = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, [since]);

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await setRecording(session, camera, since === null);
      setNow(Date.now() / 1000);
      setSince(r.recording ? r.since : null);
      if (!r.recording) Alert.alert('Video guardado', 'Está en Grabaciones > Videos del botón Grabar.');
    } catch (e) {
      Alert.alert('No se pudo', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const s = since === null ? 0 : Math.max(0, Math.floor(now - since));
  const time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return (
    <Pressable onPress={toggle} disabled={busy} hitSlop={8} style={[styles.btn, since !== null && styles.on, busy && styles.busy]}>
      <Text style={[styles.text, since !== null && styles.textOn]}>{since !== null ? `■ Cortar ${time}` : busy ? 'Empezando…' : '● Grabar'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.danger },
  on: { backgroundColor: colors.danger },
  busy: { opacity: 0.5 },
  text: { color: colors.danger, fontWeight: '700' },
  textOn: { color: colors.bg },
});
