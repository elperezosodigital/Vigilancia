import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { VideoPanel } from '../../components/VideoPanel';
import { dateTimeText } from '../../lib/format';
import {
  api,
  authHeaders,
  frameUrl,
  labelName,
  markReviewed,
  reviewClipUrl,
  type ReviewItem,
} from '../../lib/frigate';
import { useSession } from '../../lib/session';
import { useSetup } from '../../lib/setup';
import { downloadAndShare, stampForFile } from '../../lib/share';
import { colors } from '../../lib/theme';
import { useUnread } from '../../lib/unread';

// Un evento de la bandeja: el video de lo que pasó, compartirlo y saltar a la grabación.
export default function Evento() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useSession();
  const { setup } = useSetup();
  const { refresh: refreshCount } = useUnread();
  const [item, setItem] = useState<ReviewItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!session || !id) return;
    api<ReviewItem>(session, `/api/review/${encodeURIComponent(id)}`)
      .then((r) => {
        setItem(r);
        // Abrirlo cuenta como visto.
        markReviewed(session, [id])
          .then(refreshCount)
          .catch(() => undefined);
      })
      .catch(() => setError('No se encontró el evento.'));
  }, [session, id, refreshCount]);

  const source = useMemo(
    () => (session && id ? { uri: reviewClipUrl(session, id), headers: authHeaders(session) } : null),
    [session, id],
  );

  if (!session) return null;
  const cam = setup?.cameras.find((c) => c.name === item?.camera);
  const label = cam?.label ?? item?.camera ?? '';

  const share = async (kind: 'video' | 'foto') => {
    if (!item) return;
    setBusy(kind);
    try {
      const name = `${item.camera}_${stampForFile(item.start_time)}`;
      if (kind === 'video') await downloadAndShare(session, reviewClipUrl(session, item.id), `${name}.mp4`);
      else await downloadAndShare(session, frameUrl(session, item.camera, item.start_time + now), `${name}.jpg`);
    } catch (e) {
      Alert.alert('No se pudo compartir', e instanceof Error ? e.message : 'Probá de nuevo.');
    } finally {
      setBusy(null);
    }
  };

  const unmark = async () => {
    if (!item) return;
    try {
      await api(session, `/api/review/${encodeURIComponent(item.id)}/viewed`, { method: 'DELETE' });
      await refreshCount();
      router.back();
    } catch {
      Alert.alert('No se pudo', 'Probá de nuevo.');
    }
  };

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: label || 'Evento' }} />
      {source ? <VideoPanel source={source} onTime={setNow} /> : null}
      {error ? <Text style={styles.muted}>{error}</Text> : null}
      {!item && !error ? <ActivityIndicator color={colors.accent} style={{ marginTop: 20 }} /> : null}
      {item ? (
        <View style={styles.body}>
          <Text style={styles.title}>{label}</Text>
          <Text style={styles.sub}>
            {dateTimeText(item.start_time)}
            {item.end_time ? ` · ${Math.max(1, Math.round(item.end_time - item.start_time))} s` : ''}
          </Text>
          <Text style={styles.labels}>
            {[...new Set(item.data.objects ?? [])].map((l) => labelName(l.replace(/-verified$/, ''))).join(' · ') ||
              (item.severity === 'alert' ? 'Alerta' : 'Detección')}
          </Text>

          <View style={styles.actions}>
            <Action label="Compartir video" busy={busy === 'video'} onPress={() => share('video')} />
            <Action label="Compartir foto" busy={busy === 'foto'} onPress={() => share('foto')} />
          </View>
          <Text style={styles.hint}>La foto sale del momento en que está el video.</Text>
          <View style={styles.actions}>
            <Action
              label="Ver en la grabación"
              onPress={() =>
                router.push({
                  pathname: '/grabacion/[name]',
                  params: { name: item.camera, t: String(Math.floor(item.start_time)) },
                })
              }
            />
            <Action label="Marcar como no visto" onPress={unmark} />
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

function Action(props: { label: string; onPress: () => void; busy?: boolean }) {
  return (
    <Pressable style={styles.action} onPress={props.onPress} disabled={props.busy}>
      {props.busy ? <ActivityIndicator color={colors.accent} /> : <Text style={styles.actionText}>{props.label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  content: { paddingBottom: 40, maxWidth: 900, width: '100%', alignSelf: 'center' },
  body: { paddingHorizontal: 16, gap: 6 },
  title: { color: colors.text, fontSize: 20, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 14, textTransform: 'capitalize' },
  labels: { color: colors.accent, fontSize: 15, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 10 },
  action: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionText: { color: colors.accent, fontWeight: '700' },
  hint: { color: colors.muted, fontSize: 12 },
  muted: { color: colors.muted, textAlign: 'center', marginTop: 20 },
});
