import { Stack, router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
  AuthError,
  PermissionError,
  groupNameProblem,
  loadSetup,
  saveLayout,
  type Camera,
  type Group,
} from '../lib/frigate';
import { useSession } from '../lib/session';
import { colors, fonts } from '../lib/theme';

// Pantalla para cambiar los nombres de las cámaras y armar los grupos (locaciones).
// Los cambios se guardan en el server, así se ven igual en todos los teléfonos y en Frigate.

type EditGroup = Group & { key: string };

let nextKey = 0;
const newKey = () => `g${++nextKey}`;

export default function Editar() {
  const { session, refresh, signOut } = useSession();
  const [cameras, setCameras] = useState<Camera[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [groups, setGroups] = useState<EditGroup[]>([]);
  const [originalGroups, setOriginalGroups] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    setError(null);
    try {
      const setup = await loadSetup(session);
      setCameras(setup.cameras);
      setNames(Object.fromEntries(setup.cameras.map((c) => [c.name, c.customName])));
      setGroups(setup.groups.map((g) => ({ ...g, key: newKey() })));
      setOriginalGroups(setup.groups.map((g) => g.name));
      setDirty(false);
    } catch (e) {
      setError(e instanceof AuthError ? 'La sesión venció. Volvé a entrar.' : 'No hay conexión con el server.');
    }
  }, [session]);

  useEffect(() => {
    load();
  }, [load]);

  const labelOf = useMemo(() => {
    const map = new Map((cameras ?? []).map((c) => [c.name, c]));
    return (name: string) => {
      const typed = names[name]?.trim();
      return typed || map.get(name)?.label || name;
    };
  }, [cameras, names]);

  const sortedCameras = useMemo(
    () => [...(cameras ?? [])].sort((a, b) => labelOf(a.name).localeCompare(labelOf(b.name))),
    [cameras, labelOf],
  );

  const changeGroups = (fn: (gs: EditGroup[]) => EditGroup[]) => {
    setGroups(fn);
    setDirty(true);
  };

  const addGroup = () => {
    const taken = new Set(groups.map((g) => g.name.toLowerCase()));
    let n = groups.length + 1;
    while (taken.has(`locación ${n}`)) n++;
    const g: EditGroup = { key: newKey(), name: `Locación ${n}`, cameras: [], icon: 'generic' };
    changeGroups((gs) => [...gs, g]);
    setOpen(g.key);
  };

  const move = (key: string, delta: number) =>
    changeGroups((gs) => {
      const i = gs.findIndex((g) => g.key === key);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= gs.length) return gs;
      const copy = [...gs];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });

  const remove = (g: EditGroup) =>
    Alert.alert('Borrar grupo', `¿Borrar "${g.name}"? Las cámaras no se borran, solo el grupo.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Borrar', style: 'destructive', onPress: () => changeGroups((gs) => gs.filter((x) => x.key !== g.key)) },
    ]);

  const toggleCamera = (key: string, cam: string) =>
    changeGroups((gs) =>
      gs.map((g) =>
        g.key !== key
          ? g
          : { ...g, cameras: g.cameras.includes(cam) ? g.cameras.filter((c) => c !== cam) : [...g.cameras, cam] },
      ),
    );

  const save = async () => {
    if (!session || !cameras) return;
    for (const g of groups) {
      const problem = groupNameProblem(
        g.name,
        groups.filter((o) => o.key !== g.key).map((o) => o.name),
      );
      if (problem) {
        setOpen(g.key);
        Alert.alert('Revisá el grupo', problem);
        return;
      }
      if (g.cameras.length === 0) {
        setOpen(g.key);
        Alert.alert('Revisá el grupo', `"${g.name.trim()}" no tiene cámaras. Elegí al menos una o borralo.`);
        return;
      }
    }
    setSaving(true);
    try {
      try {
        await saveLayout(session, cameras, names, groups, originalGroups);
      } catch (e) {
        if (!(e instanceof AuthError)) throw e;
        const fresh = await refresh();
        await saveLayout(fresh ?? session, cameras, names, groups, originalGroups);
      }
      setDirty(false);
      router.back();
    } catch (e) {
      Alert.alert(
        'No se guardó',
        e instanceof PermissionError
          ? 'Este usuario no puede cambiar nombres ni grupos. Entrá con el usuario admin de Frigate.'
          : e instanceof Error
            ? e.message
            : 'Probá de nuevo.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen
        options={{
          title: 'Editar',
          headerRight: () =>
            saving ? (
              <ActivityIndicator color={colors.accent} />
            ) : (
              <Pressable onPress={save} disabled={!dirty} hitSlop={8}>
                <Text style={[styles.save, !dirty && styles.saveOff]}>Guardar</Text>
              </Pressable>
            ),
        }}
      />
      {error ? (
        <View style={styles.center}>
          <Text style={styles.error}>{error}</Text>
          <Pressable style={styles.button} onPress={load}>
            <Text style={styles.buttonText}>Reintentar</Text>
          </Pressable>
        </View>
      ) : !cameras ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.section}>Grupos (locaciones)</Text>
          <Text style={styles.help}>Cada grupo es una pestaña arriba del mosaico. Una cámara puede estar en varios.</Text>

          {groups.map((g, i) => {
            const isOpen = open === g.key;
            return (
              <View key={g.key} style={styles.card}>
                <View style={styles.row}>
                  <TextInput
                    style={[styles.input, styles.flex]}
                    value={g.name}
                    onChangeText={(t) => changeGroups((gs) => gs.map((x) => (x.key === g.key ? { ...x, name: t } : x)))}
                    placeholder="Nombre del grupo"
                    placeholderTextColor={colors.muted}
                  />
                  <SmallButton label="↑" onPress={() => move(g.key, -1)} disabled={i === 0} />
                  <SmallButton label="↓" onPress={() => move(g.key, 1)} disabled={i === groups.length - 1} />
                </View>
                <View style={styles.rowBetween}>
                  <Pressable onPress={() => setOpen(isOpen ? null : g.key)} hitSlop={6}>
                    <Text style={styles.link}>
                      {g.cameras.length === 1 ? '1 cámara' : `${g.cameras.length} cámaras`} ·{' '}
                      {isOpen ? 'Listo' : 'Elegir cámaras'}
                    </Text>
                  </Pressable>
                  <SmallButton label="Borrar grupo" onPress={() => remove(g)} danger />
                </View>
                {!isOpen && g.cameras.length > 0 && (
                  <Text style={styles.muted} numberOfLines={2}>
                    {g.cameras.map(labelOf).join(', ')}
                  </Text>
                )}
                {isOpen &&
                  sortedCameras.map((c) => {
                    const on = g.cameras.includes(c.name);
                    return (
                      <Pressable key={c.name} style={styles.check} onPress={() => toggleCamera(g.key, c.name)}>
                        <View style={[styles.box, on && styles.boxOn]}>{on && <Text style={styles.tick}>✓</Text>}</View>
                        <Text style={styles.checkText}>{labelOf(c.name)}</Text>
                      </Pressable>
                    );
                  })}
              </View>
            );
          })}

          <Pressable style={styles.button} onPress={addGroup}>
            <Text style={styles.buttonText}>+ Nuevo grupo</Text>
          </Pressable>

          <Text style={[styles.section, styles.spaced]}>Nombres de las cámaras</Text>
          <Text style={styles.help}>Dejalo vacío para usar el nombre de la cámara en Wyze.</Text>
          {cameras.map((c) => (
            <View key={c.name} style={styles.nameRow}>
              <Text style={styles.camId}>{c.name}</Text>
              <TextInput
                style={styles.input}
                value={names[c.name] ?? ''}
                onChangeText={(t) => {
                  setNames((n) => ({ ...n, [c.name]: t }));
                  setDirty(true);
                }}
                placeholder={c.name.replace(/[_-]+/g, ' ')}
                placeholderTextColor={colors.muted}
                maxLength={40}
              />
            </View>
          ))}

          <Text style={[styles.section, styles.spaced]}>Cuenta</Text>
          <Text style={styles.help}>Conectado a {session?.server} como {session?.user}.</Text>
          <Pressable
            style={styles.button}
            onPress={() =>
              Alert.alert('Cerrar sesión', 'Vas a tener que poner la clave de nuevo para entrar.', [
                { text: 'Cancelar', style: 'cancel' },
                {
                  text: 'Cerrar sesión',
                  style: 'destructive',
                  onPress: async () => {
                    await signOut();
                    router.replace('/login');
                  },
                },
              ])
            }
          >
            <Text style={[styles.buttonText, styles.danger]}>Cerrar sesión</Text>
          </Pressable>
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}

function SmallButton(props: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable onPress={props.onPress} disabled={props.disabled} hitSlop={4} style={styles.small}>
      <Text style={[styles.smallText, props.danger && styles.danger, props.disabled && styles.saveOff]}>
        {props.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  content: { padding: 16, paddingBottom: 48, gap: 10, maxWidth: 720, width: '100%', alignSelf: 'center' },
  section: { color: colors.text, fontSize: 18, fontFamily: fonts.display },
  spaced: { marginTop: 18 },
  help: { color: colors.muted, fontSize: 13 },
  card: { backgroundColor: colors.panel, borderColor: colors.border, borderWidth: 1, borderRadius: 10, padding: 12, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  input: {
    backgroundColor: colors.tile,
    color: colors.text,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 16,
  },
  small: { paddingHorizontal: 8, paddingVertical: 6 },
  smallText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  danger: { color: colors.danger },
  link: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 13 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  box: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tick: { color: colors.onAccent, fontSize: 14, fontWeight: '800' },
  checkText: { color: colors.text, fontSize: 15 },
  nameRow: { gap: 4 },
  camId: { color: colors.muted, fontSize: 12 },
  button: { backgroundColor: colors.tile, borderColor: colors.border, borderWidth: 1, borderRadius: 8, padding: 12, alignItems: 'center' },
  buttonText: { color: colors.accent, fontSize: 15, fontWeight: '700' },
  save: { color: colors.accent, fontSize: 16, fontWeight: '700' },
  saveOff: { opacity: 0.4 },
  error: { color: colors.text, textAlign: 'center' },
});
