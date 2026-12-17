import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AuthError } from '../lib/frigate';
import { useSession } from '../lib/session';
import { colors } from '../lib/theme';

export default function Login() {
  const { session, signIn } = useSession();
  const [server, setServer] = useState(session?.server ?? '');
  const [user, setUser] = useState(session?.user ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!server || !user || !password) {
      setError('Completá los tres campos');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(server, user, password);
      router.replace('/');
    } catch (e) {
      setError(
        e instanceof AuthError
          ? e.message
          : 'No se pudo llegar al server. Revisá la dirección y que Tailscale esté encendido en este teléfono.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.title}>Conectar al server</Text>
          <Text style={styles.label}>Dirección</Text>
          <TextInput
            style={styles.input}
            value={server}
            onChangeText={setServer}
            placeholder="https://server.tu-red.ts.net"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <Text style={styles.label}>Usuario</Text>
          <TextInput
            style={styles.input}
            value={user}
            onChangeText={setUser}
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="username"
          />
          <Text style={styles.label}>Clave</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            textContentType="password"
            onSubmitEditing={submit}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable style={[styles.button, busy && styles.buttonBusy]} onPress={submit} disabled={busy}>
            {busy ? <ActivityIndicator color={colors.bg} /> : <Text style={styles.buttonText}>Entrar</Text>}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  container: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  card: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    backgroundColor: colors.panel,
    borderRadius: 14,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: { color: colors.text, fontSize: 22, fontWeight: '700', marginBottom: 12 },
  label: { color: colors.muted, fontSize: 13, marginTop: 12, marginBottom: 6 },
  input: {
    backgroundColor: colors.bg,
    color: colors.text,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
  },
  error: { color: colors.danger, marginTop: 14 },
  button: {
    marginTop: 20,
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  buttonBusy: { opacity: 0.7 },
  buttonText: { color: colors.bg, fontSize: 16, fontWeight: '700' },
});
