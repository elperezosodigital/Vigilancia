import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { dateTimeText } from '../lib/format';
import { api, authHeaders, labelName } from '../lib/frigate';
import { useSession } from '../lib/session';
import { useSetup } from '../lib/setup';
import { colors } from '../lib/theme';

// Búsqueda por descripción ("camioneta blanca"): usa la búsqueda semántica de Frigate,
// que compara el texto con las fotos de cada evento. Hay que encenderla en el server.

type Found = { id: string; camera: string; label: string; start_time: number; end_time: number | null };

export default function Buscar() {
  const { session } = useSession();
  const { setup } = useSetup();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Found[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!session) return null;
  const label = (name: string) => setup?.cameras.find((c) => c.name === name)?.label ?? name;

  const search = async () => {
    const q = query.trim();
    if (!q) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<Found[]>(session, `/api/events/search?query=${encodeURIComponent(q)}&search_type=thumbnail&limit=50`, {
        fresh: true,
        timeoutMs: 30000,
      });
      setItems(r ?? []);
      setOff(false);
    } catch (e) {
      const m = (e as Error).message;
      if (/not enabled/i.test(m)) setOff(true);
      else setError(m);
    } finally {
      setBusy(false);
    }
  };

  const enable = () =>
    Alert.alert(
      'Encender la búsqueda',
      'Frigate se reinicia (unos 30 segundos sin grabar) y empieza a analizar las fotos de los eventos. Usa más procesador y unos 2 GB más de memoria. Si el server se pone lento, se apaga desde aquí mismo.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Encender',
          onPress: async () => {
            try {
              await api(session, '/api/config/set', {
                method: 'PUT',
                body: { requires_restart: 1, config_data: { semantic_search: { enabled: true, model_size: 'small' } } },
              });
              await api(session, '/api/restart', { method: 'POST' }).catch(() => undefined);
              Alert.alert('Listo', 'Frigate se está reiniciando. Los eventos nuevos se pueden buscar enseguida; los viejos se van agregando de a poco.');
              setOff(false);
            } catch (e) {
              setError((e as Error).message);
            }
          },
        },
      ],
    );

  return (
    <View style={styles.flex}>
      <View style={styles.bar}>
        <TextInput
          style={styles.input}
          placeholder="Ej: camioneta blanca, persona con mochila"
          placeholderTextColor={colors.muted}
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={search}
          returnKeyType="search"
          autoFocus
        />
        <Pressable style={styles.go} onPress={search}>
          <Text style={styles.goText}>Buscar</Text>
        </Pressable>
      </View>
      {busy ? <ActivityIndicator color={colors.accent} style={{ marginTop: 30 }} /> : null}
      {error ? <Text style={styles.msg}>{error}</Text> : null}
      {off ? (
        <View style={styles.offBox}>
          <Text style={styles.msg}>La búsqueda por descripción está apagada en el server.</Text>
          {setup?.isAdmin ? (
            <Pressable style={styles.go} onPress={enable}>
              <Text style={styles.goText}>Encenderla</Text>
            </Pressable>
          ) : (
            <Text style={styles.msg}>Pedile al administrador que la encienda.</Text>
          )}
        </View>
      ) : null}
      {items && !busy ? (
        <FlatList
          data={items}
          keyExtractor={(i) => i.id}
          numColumns={2}
          contentContainerStyle={{ padding: 4 }}
          ListEmptyComponent={<Text style={styles.msg}>No encontré nada parecido.</Text>}
          renderItem={({ item }) => (
            <Pressable
              style={styles.card}
              onPress={() =>
                router.push({ pathname: '/grabacion/[name]', params: { name: item.camera, t: String(Math.floor(item.start_time)) } })
              }
            >
              <Image
                style={styles.thumb}
                source={{ uri: `${session.server}/api/events/${encodeURIComponent(item.id)}/thumbnail.webp`, headers: authHeaders(session) }}
              />
              <Text style={styles.cardTitle} numberOfLines={1}>
                {labelName(item.label)} · {label(item.camera)}
              </Text>
              <Text style={styles.cardNote}>{dateTimeText(item.start_time)}</Text>
            </Pressable>
          )}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  bar: { flexDirection: 'row', gap: 8, padding: 10, backgroundColor: colors.panel },
  input: { flex: 1, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 15 },
  go: { backgroundColor: colors.accent, borderRadius: 10, paddingHorizontal: 14, justifyContent: 'center', paddingVertical: 9, alignSelf: 'center' },
  goText: { color: colors.onAccent, fontWeight: '800' },
  msg: { color: colors.muted, textAlign: 'center', margin: 16, fontSize: 14 },
  offBox: { alignItems: 'center' },
  card: { flex: 1 / 2, margin: 4, backgroundColor: colors.panel, borderRadius: 10, overflow: 'hidden' },
  thumb: { width: '100%', aspectRatio: 1, backgroundColor: colors.tile },
  cardTitle: { color: colors.text, fontWeight: '700', fontSize: 13, paddingHorizontal: 8, paddingTop: 6 },
  cardNote: { color: colors.muted, fontSize: 12, paddingHorizontal: 8, paddingBottom: 8 },
});
