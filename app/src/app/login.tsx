import { router } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ImageBackground,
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
import { brand, fonts } from '../lib/theme';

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
    <ImageBackground source={require('../../assets/marca/fondo-selva.jpg')} resizeMode="cover" style={styles.flex}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <Image source={require('../../assets/marca/logo-nombre.png')} style={styles.logo} />
            <Text style={styles.title}>VIGILANCIA</Text>
            <Text style={styles.subtitle}>Conectá la app a tu server</Text>
            <Text style={styles.label}>Dirección</Text>
            <TextInput
              style={styles.input}
              value={server}
              onChangeText={setServer}
              placeholder="https://server.tu-red.ts.net"
              placeholderTextColor={brand.tintaSuave}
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
              {busy ? <ActivityIndicator color={brand.crema} /> : <Text style={styles.buttonText}>ENTRAR</Text>}
            </Pressable>
          </View>
          <Text style={styles.footer}>Hecho por El Perezoso Digital</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: brand.verdeNoche },
  container: { flexGrow: 1, justifyContent: 'center', padding: 20, paddingVertical: 48 },
  card: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    backgroundColor: brand.crema,
    borderRadius: 18,
    padding: 22,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  logo: { width: 170, height: 173, alignSelf: 'center', resizeMode: 'contain' },
  title: { color: brand.verdeNoche, fontFamily: fonts.display, fontSize: 26, textAlign: 'center', marginTop: 6 },
  subtitle: { color: brand.tintaSuave, fontSize: 14, textAlign: 'center', marginTop: 2, marginBottom: 4 },
  label: { color: brand.tinta, fontSize: 13, fontWeight: '700', marginTop: 14, marginBottom: 6 },
  input: {
    backgroundColor: '#FFFFFF',
    color: brand.tinta,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: brand.crema2,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
  },
  error: { color: '#B42318', marginTop: 14 },
  button: {
    marginTop: 22,
    backgroundColor: brand.verdeSelva,
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
  },
  buttonBusy: { opacity: 0.7 },
  buttonText: { color: brand.crema, fontFamily: fonts.display, fontSize: 18, letterSpacing: 2 },
  footer: { color: brand.crema, opacity: 0.85, textAlign: 'center', marginTop: 18, fontSize: 12 },
});
