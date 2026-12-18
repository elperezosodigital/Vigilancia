import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ROLE_PREFIX,
  createUser,
  deleteUser,
  listUsers,
  roleForGroup,
  type FrigateUser,
} from '../lib/frigate';
import { useSession } from '../lib/session';
import { useSetup } from '../lib/setup';
import { colors } from '../lib/theme';

// Usuarios por locación: cada uno entra con su usuario y clave y solo ve las cámaras
// de su grupo. Son "solo mirar": no pueden cambiar nombres, grupos ni usuarios.
export default function Usuarios() {
  const { session } = useSession();
  const { setup, reload } = useSetup();
  const [users, setUsers] = useState<FrigateUser[] | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [access, setAccess] = useState<string>('__all__');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      setUsers(await listUsers(session));
    } catch {
      setUsers([]);
    }
  }, [session]);

  useEffect(() => {
    load();
  }, [load]);

  const roleText = (role: string) => {
    if (role === 'admin') return 'Administrador · todo';
    if (role === 'viewer') return 'Todas las cámaras · solo mirar';
    if (role.startsWith(ROLE_PREFIX)) {
      const g = setup?.groups.find((x) => roleForGroup(x.name) === role);
      return g ? `Solo ${g.name} · ${g.cameras.length} cámaras` : `Locación ${role.slice(ROLE_PREFIX.length)}`;
    }
    return role;
  };

  const create = async () => {
    if (!session || !setup) return;
    const u = username.trim();
    if (!/^[A-Za-z0-9._]+$/.test(u)) {
      Alert.alert('Revisá el usuario', 'Solo letras sin tilde, números, punto y guion bajo. Sin espacios.');
      return;
    }
    if (password.length < 12) {
      Alert.alert('Revisá la clave', 'La clave necesita al menos 12 caracteres.');
      return;
    }
    const group = setup.groups.find((g) => g.name === access);
    setBusy(true);
    try {
      await createUser(session, u, password, group ? { kind: 'group', group } : { kind: 'all' });
      setUsername('');
      setPassword('');
      await Promise.all([load(), reload()]);
      Alert.alert(
        'Usuario creado',
        `Pasale a la persona la dirección del server, el usuario "${u}" y la clave. Necesita Tailscale con tu red compartida.`,
      );
    } catch (e) {
      Alert.alert('No se creó', e instanceof Error ? e.message : 'Probá de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const remove = (u: FrigateUser) =>
    Alert.alert('Borrar usuario', `"${u.username}" ya no va a poder entrar.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          if (!session) return;
          try {
            await deleteUser(session, u.username);
            await load();
          } catch (e) {
            Alert.alert('No se borró', e instanceof Error ? e.message : 'Probá de nuevo.');
          }
        },
      },
    ]);

  if (!setup?.isAdmin) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>Solo el administrador maneja los usuarios.</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.section}>Usuarios</Text>
        {users === null ? <ActivityIndicator color={colors.accent} /> : null}
        {users?.map((u) => (
          <View key={u.username} style={styles.row}>
            <View style={styles.flex1}>
              <Text style={styles.title}>{u.username}</Text>
              <Text style={styles.note}>{roleText(u.role)}</Text>
            </View>
            {u.username !== 'admin' && u.username !== setup.profile.username ? (
              <Pressable onPress={() => remove(u)} hitSlop={8}>
                <Text style={styles.danger}>Borrar</Text>
              </Pressable>
            ) : null}
          </View>
        ))}

        <Text style={styles.section}>Nuevo usuario</Text>
        <View style={styles.card}>
          <Text style={styles.label}>Usuario</Text>
          <TextInput
            style={styles.input}
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="ej. maria.local"
            placeholderTextColor={colors.muted}
          />
          <Text style={styles.label}>Clave (12 caracteres o más)</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
          />
          <Text style={styles.label}>Qué puede ver</Text>
          <View style={styles.options}>
            <Option on={access === '__all__'} label="Todas las cámaras" onPress={() => setAccess('__all__')} />
            {setup.groups.map((g) => (
              <Option key={g.name} on={access === g.name} label={`Solo ${g.name}`} onPress={() => setAccess(g.name)} />
            ))}
          </View>
          {setup.groups.length === 0 ? (
            <Text style={styles.note}>Para dar acceso a una sola locación, primero armá los grupos en Nombres y grupos.</Text>
          ) : null}
          <Text style={styles.note}>Todos los usuarios nuevos son "solo mirar".</Text>
          <Pressable style={styles.button} onPress={create} disabled={busy}>
            {busy ? <ActivityIndicator color={colors.onAccent} /> : <Text style={styles.buttonText}>Crear usuario</Text>}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Option(props: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={props.onPress} style={[styles.option, props.on && styles.optionOn]}>
      <Text style={[styles.optionText, props.on && styles.optionTextOn]}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg, padding: 24 },
  content: { paddingBottom: 48, maxWidth: 720, width: '100%', alignSelf: 'center' },
  section: { color: colors.muted, fontWeight: '800', fontSize: 13, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.panel,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  title: { color: colors.text, fontSize: 16, fontWeight: '600' },
  note: { color: colors.muted, fontSize: 12, marginTop: 4 },
  danger: { color: colors.danger, fontWeight: '700' },
  muted: { color: colors.muted, textAlign: 'center' },
  card: { marginHorizontal: 16, padding: 14, borderRadius: 12, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.border },
  label: { color: colors.text, fontWeight: '700', fontSize: 13, marginTop: 10, marginBottom: 6 },
  input: {
    backgroundColor: colors.tile,
    color: colors.text,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    fontSize: 16,
  },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  optionOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  optionText: { color: colors.text, fontWeight: '700' },
  optionTextOn: { color: colors.onAccent },
  button: { marginTop: 14, backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  buttonText: { color: colors.onAccent, fontWeight: '800', fontSize: 15 },
});
