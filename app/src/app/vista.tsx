import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useSetup } from '../lib/setup';
import { colors } from '../lib/theme';
import { useViews } from '../lib/views';

// Crear o editar un mosaico guardado ("Entradas", "Solo garajes"...). Se guarda en este teléfono.
export default function Vista() {
  const { nombre } = useLocalSearchParams<{ nombre?: string }>();
  const { setup } = useSetup();
  const { views, saveView, deleteView } = useViews();
  const existing = views.find((v) => v.name === nombre);
  const [name, setName] = useState(existing?.name ?? '');
  const [picked, setPicked] = useState<string[]>(existing?.cameras ?? []);
  const cams = useMemo(() => setup?.cameras ?? [], [setup]);

  const toggle = (c: string) => setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));

  const save = async () => {
    const n = name.trim();
    if (n.length < 2) return Alert.alert('Falta el nombre', 'Ponele un nombre de al menos 2 letras.');
    if (!picked.length) return Alert.alert('Faltan cámaras', 'Elegí al menos una cámara.');
    if (setup?.groups.some((g) => g.name.toLowerCase() === n.toLowerCase()) || n.toLowerCase() === 'todas')
      return Alert.alert('Nombre repetido', 'Ya hay una pestaña con ese nombre.');
    await saveView({ name: n, cameras: picked }, existing?.name);
    router.back();
  };

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen
        options={{
          title: existing ? 'Editar mosaico' : 'Nuevo mosaico',
          headerRight: () => (
            <Pressable onPress={save} hitSlop={8}>
              <Text style={styles.save}>Guardar</Text>
            </Pressable>
          ),
        }}
      />
      <Text style={styles.help}>Un mosaico guardado junta cámaras de cualquier locación. Se guarda solo en este teléfono.</Text>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder="Nombre, ej. Entradas"
        placeholderTextColor={colors.muted}
        maxLength={24}
      />
      {cams.map((c) => {
        const on = picked.includes(c.name);
        return (
          <Pressable key={c.name} style={styles.check} onPress={() => toggle(c.name)}>
            <View style={[styles.box, on && styles.boxOn]}>{on ? <Text style={styles.tick}>✓</Text> : null}</View>
            <Text style={styles.checkText}>{c.label}</Text>
          </Pressable>
        );
      })}
      {existing ? (
        <Pressable
          style={styles.delete}
          onPress={() =>
            Alert.alert('Borrar mosaico', `¿Borrar "${existing.name}"?`, [
              { text: 'Cancelar', style: 'cancel' },
              {
                text: 'Borrar',
                style: 'destructive',
                onPress: async () => {
                  await deleteView(existing.name);
                  router.back();
                },
              },
            ])
          }
        >
          <Text style={styles.deleteText}>Borrar este mosaico</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 8, paddingBottom: 48, maxWidth: 720, width: '100%', alignSelf: 'center' },
  help: { color: colors.muted, fontSize: 13 },
  input: {
    backgroundColor: colors.tile,
    color: colors.text,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    fontSize: 16,
    marginBottom: 8,
  },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  box: { width: 22, height: 22, borderRadius: 5, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tick: { color: colors.onAccent, fontWeight: '800' },
  checkText: { color: colors.text, fontSize: 16 },
  save: { color: colors.accent, fontSize: 16, fontWeight: '700' },
  delete: { marginTop: 20, alignItems: 'center', padding: 12 },
  deleteText: { color: colors.danger, fontWeight: '700' },
});
