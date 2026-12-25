import { Redirect, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { VideoPanel } from '../components/VideoPanel';
import { bytesText } from '../lib/format';
import { authHeaders } from '../lib/frigate';
import { clipUrl, deleteClip, fetchRecordings, type Clip } from '../lib/grabar';
import { useSession } from '../lib/session';
import { useSetup } from '../lib/setup';
import { downloadAndShare, stampForFile } from '../lib/share';
import { colors } from '../lib/theme';

// Videos guardados con el botón Grabar: verlos, compartirlos o borrarlos.
export default function Grabados() {
  const { session } = useSession();
  const { setup } = useSetup();
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      setClips((await fetchRecordings(session)).clips);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const source = useMemo(
    () => (session && openId ? { uri: clipUrl(session, openId), headers: authHeaders(session) } : null),
    [session, openId],
  );

  if (!session) return <Redirect href="/login" />;
  const label = (c: string) => setup?.cameras.find((x) => x.name === c)?.label ?? c;

  const share = async (c: Clip) => {
    if (sharing) return;
    setSharing(c.id);
    try {
      await downloadAndShare(session, clipUrl(session, c.id), `${c.camera}_${stampForFile(c.end)}.mp4`);
    } catch (e) {
      Alert.alert('No se pudo compartir', (e as Error).message);
    } finally {
      setSharing(null);
    }
  };
  const remove = (c: Clip) =>
    Alert.alert('¿Borrar este video?', 'Se borra del server y no se puede recuperar.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteClip(session, c.id);
            if (openId === c.id) setOpenId(null);
            await load();
          } catch (e) {
            Alert.alert('No se pudo borrar', (e as Error).message);
          }
        },
      },
    ]);

  return (
    <View style={styles.flex}>
      {source ? <VideoPanel key={openId} source={source} /> : null}
      <FlatList
        data={clips ?? []}
        keyExtractor={(c) => c.id}
        onRefresh={load}
        refreshing={false}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {error || (clips ? 'Todavía no grabaste nada. Abrí una cámara y tocá Grabar.' : 'Cargando…')}
          </Text>
        }
        renderItem={({ item: c }) => (
          <View style={[styles.row, openId === c.id && styles.rowOn]}>
            <Pressable style={styles.info} disabled={c.recording} onPress={() => setOpenId(c.id)}>
              <Text style={styles.name}>{label(c.camera)}</Text>
              <Text style={styles.note}>
                {c.recording
                  ? 'Grabando ahora…'
                  : `${new Date(c.end * 1000).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${bytesText(c.size / 1048576)}`}
              </Text>
            </Pressable>
            {c.recording ? null : (
              <>
                <Pressable onPress={() => share(c)} hitSlop={8}>
                  <Text style={styles.link}>{sharing === c.id ? 'Bajando…' : 'Compartir'}</Text>
                </Pressable>
                {setup?.isAdmin ? (
                  <Pressable onPress={() => remove(c)} hitSlop={8}>
                    <Text style={styles.delete}>Borrar</Text>
                  </Pressable>
                ) : null}
              </>
            )}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowOn: { backgroundColor: colors.panel },
  info: { flex: 1 },
  name: { color: colors.text, fontSize: 16, fontWeight: '600' },
  note: { color: colors.muted, fontSize: 13, marginTop: 2 },
  link: { color: colors.accent, fontWeight: '700' },
  delete: { color: colors.danger, fontWeight: '700' },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 40, paddingHorizontal: 24 },
});
