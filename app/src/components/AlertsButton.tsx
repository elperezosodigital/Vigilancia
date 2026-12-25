import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text } from 'react-native';

import { detectionOn, registerPush, saveAvisosPrefs, savedPushToken, setDetection } from '../lib/avisos';
import { type Session } from '../lib/frigate';
import { colors } from '../lib/theme';

// Enciende o apaga los avisos. Apagado, el server tampoco busca personas en el
// video, así no gasta procesador. Al encenderlo, prepara también este teléfono.
export function AlertsButton({ session }: { session: Session }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      detectionOn(session).then(setOn, () => {});
    }, [session]),
  );

  const toggle = async () => {
    if (busy || on === null) return;
    const next = !on;
    setBusy(true);
    try {
      setOn(await setDetection(session, next));
    } catch (e) {
      Alert.alert('No se pudo', (e as Error).message);
      setBusy(false);
      return;
    }
    if (next) {
      try {
        const token = (await savedPushToken()) ?? (await registerPush(session)).token;
        await saveAvisosPrefs(session, token, { enabled: true });
      } catch (e) {
        Alert.alert('El server ya detecta, pero este teléfono no va a recibir avisos', (e as Error).message);
      }
    }
    setBusy(false);
  };

  // El server todavía no tiene esta función, o no hay conexión.
  if (on === null) return null;
  return (
    <Pressable
      onPress={toggle}
      disabled={busy}
      accessibilityRole="switch"
      accessibilityState={{ checked: on, busy }}
      style={[styles.btn, on && styles.on, busy && styles.busy]}
    >
      <Text style={[styles.text, on && styles.textOn]}>{on ? '🔔 Avisos: sí' : '🔕 Avisos: no'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  on: { backgroundColor: colors.accent, borderColor: colors.accent },
  busy: { opacity: 0.5 },
  text: { color: colors.text, fontSize: 14, fontWeight: '700' },
  textOn: { color: colors.onAccent },
});
