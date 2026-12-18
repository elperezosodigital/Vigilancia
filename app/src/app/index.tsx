import { Redirect, Stack, router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { AuthError, authHeaders, loadSetup, snapshotUrl, type FrigateSetup } from '../lib/frigate';
import { EXTERNAL_CAMERAS, openExternalApp, type ExternalCamera } from '../lib/external';
import { useSession } from '../lib/session';
import { colors } from '../lib/theme';

const ALL = 'Todas';
const REFRESH_MS = 2000;

export default function Mosaic() {
  const { ready, session, refresh, signOut } = useSession();
  const [setup, setSetup] = useState<FrigateSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [group, setGroup] = useState(ALL);
  const [stamp, setStamp] = useState(() => Date.now());
  const triedRefresh = useRef(false);
  const { width } = useWindowDimensions();

  const load = useCallback(async () => {
    if (!session) return;
    setError(null);
    try {
      setSetup(await loadSetup(session));
      triedRefresh.current = false;
    } catch (e) {
      if (e instanceof AuthError && !triedRefresh.current) {
        triedRefresh.current = true;
        try {
          await refresh(); // cambia la sesión y vuelve a correr load
          return;
        } catch {
          // cae al error de abajo
        }
      }
      setError(
        e instanceof AuthError
          ? 'La sesión venció. Volvé a entrar.'
          : 'No hay conexión con el server. Revisá que Tailscale esté encendido.',
      );
    }
  }, [session, refresh]);

  // Se vuelve a leer al entrar a la pantalla, así se ven los cambios hechos en Editar.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Refresca las imágenes solo mientras esta pantalla está a la vista y la app abierta.
  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setInterval> | null = null;
      const startTimer = () => {
        if (!timer) timer = setInterval(() => setStamp(Date.now()), REFRESH_MS);
      };
      const stopTimer = () => {
        if (timer) clearInterval(timer);
        timer = null;
      };
      startTimer();
      const sub = AppState.addEventListener('change', (s) => (s === 'active' ? startTimer() : stopTimer()));
      return () => {
        stopTimer();
        sub.remove();
      };
    }, []),
  );

  const tabs = useMemo(() => {
    const names = [ALL, ...(setup?.groups.map((g) => g.name) ?? [])];
    for (const e of EXTERNAL_CAMERAS) if (!names.includes(e.group)) names.push(e.group);
    return names;
  }, [setup]);
  useEffect(() => {
    if (!tabs.includes(group)) setGroup(ALL);
  }, [tabs, group]);
  const visible = useMemo((): Tile[] => {
    if (!setup) return [];
    const externals: Tile[] = EXTERNAL_CAMERAS.filter((e) => group === ALL || e.group === group).map(
      (e) => ({ kind: 'external', key: `ext:${e.id}`, ext: e }),
    );
    let cams = setup.cameras;
    if (group !== ALL) {
      const names = new Set(setup.groups.find((g) => g.name === group)?.cameras ?? []);
      cams = cams.filter((c) => names.has(c.name));
    }
    return [...cams.map((c): Tile => ({ kind: 'camera', key: c.name, cam: c })), ...externals];
  }, [setup, group]);

  if (!ready) return <Centered><ActivityIndicator color={colors.accent} /></Centered>;
  if (!session) return <Redirect href="/login" />;

  const columns = width >= 1100 ? 4 : width >= 700 ? 3 : width >= 380 ? 2 : 1;
  const gap = 8;
  const tileWidth = (width - gap * (columns + 1)) / columns;
  const imgHeight = Math.round(Math.min(720, (tileWidth * 9) / 16) * 2);

  return (
    <View style={styles.flex}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={styles.headerButtons}>
              <Pressable onPress={() => router.push('/editar')} hitSlop={8}>
                <Text style={styles.headerLink}>Editar</Text>
              </Pressable>
              <Pressable onPress={() => router.push('/grabaciones')} hitSlop={8}>
                <Text style={styles.headerLink}>Grabaciones</Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  await signOut();
                  router.replace('/login');
                }}
                hitSlop={8}
              >
                <Text style={styles.headerMuted}>Salir</Text>
              </Pressable>
            </View>
          ),
        }}
      />

      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
          {tabs.map((t) => (
            <Pressable key={t} onPress={() => setGroup(t)} style={[styles.tab, group === t && styles.tabActive]}>
              <Text style={[styles.tabText, group === t && styles.tabTextActive]}>{t}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {error ? (
        <Centered>
          <Text style={styles.error}>{error}</Text>
          <Pressable style={styles.retry} onPress={error.includes('sesión') ? () => router.replace('/login') : load}>
            <Text style={styles.retryText}>{error.includes('sesión') ? 'Entrar' : 'Reintentar'}</Text>
          </Pressable>
        </Centered>
      ) : !setup ? (
        <Centered><ActivityIndicator color={colors.accent} /></Centered>
      ) : (
        <FlatList
          key={columns}
          data={visible}
          numColumns={columns}
          keyExtractor={(t) => t.key}
          contentContainerStyle={{ padding: gap / 2 }}
          ListEmptyComponent={<Text style={styles.empty}>No hay cámaras en este grupo.</Text>}
          renderItem={({ item: tile }) =>
            tile.kind === 'external' ? (
              <Pressable style={{ width: tileWidth, margin: gap / 2 }} onPress={() => openExternalApp(tile.ext)}>
                <View style={styles.tile}>
                  <View style={[styles.image, styles.sleepy]}>
                    <Text style={styles.externalIcon}>↗︎</Text>
                    <Text style={styles.sleepyText}>{tile.ext.note}</Text>
                    <Text style={styles.externalAction}>Abrir app Eufy</Text>
                  </View>
                  <View style={styles.caption}>
                    <View style={[styles.dot, styles.dotExternal]} />
                    <Text style={styles.captionText} numberOfLines={1}>
                      {tile.ext.label}
                    </Text>
                  </View>
                </View>
              </Pressable>
            ) : (
            <Pressable
              style={{ width: tileWidth, margin: gap / 2 }}
              onPress={() => router.push({ pathname: '/camara/[name]', params: { name: tile.cam.name } })}
            >
              <View style={styles.tile}>
                {tile.cam.liveOnly ? (
                  <View style={[styles.image, styles.sleepy]}>
                    <Text style={styles.sleepyIcon}>☀︎</Text>
                    <Text style={styles.sleepyText}>Cámara solar · tocá para ver en vivo</Text>
                  </View>
                ) : (
                  <Image
                    style={styles.image}
                    resizeMode="cover"
                    fadeDuration={0}
                    source={{
                      uri: snapshotUrl(session, tile.cam.name, imgHeight, stamp),
                      headers: authHeaders(session),
                      cache: 'reload',
                    }}
                  />
                )}
                <View style={styles.caption}>
                  <View style={[styles.dot, tile.cam.liveOnly && styles.dotSleepy]} />
                  <Text style={styles.captionText} numberOfLines={1}>
                    {tile.cam.label}
                  </Text>
                </View>
              </View>
            </Pressable>
            )
          }
        />
      )}
    </View>
  );
}

type Tile =
  | { kind: 'camera'; key: string; cam: FrigateSetup['cameras'][number] }
  | { kind: 'external'; key: string; ext: ExternalCamera };

function Centered({ children }: { children: React.ReactNode }) {
  return <View style={styles.centered}>{children}</View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.bg },
  headerButtons: { flexDirection: 'row', gap: 18, alignItems: 'center' },
  headerLink: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  headerMuted: { color: colors.muted, fontSize: 15 },
  tabs: { paddingHorizontal: 8, paddingVertical: 10, gap: 8 },
  tab: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  tabText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  tabTextActive: { color: colors.bg },
  tile: { borderRadius: 10, overflow: 'hidden', backgroundColor: colors.tile },
  image: { width: '100%', aspectRatio: 16 / 9, backgroundColor: colors.tile },
  caption: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accent },
  dotSleepy: { backgroundColor: colors.solar },
  sleepy: { alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12, paddingBottom: 18 },
  sleepyIcon: { color: colors.solar, fontSize: 28 },
  sleepyText: { color: colors.muted, fontSize: 12, textAlign: 'center' },
  externalIcon: { color: colors.accent, fontSize: 24 },
  externalAction: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  dotExternal: { backgroundColor: colors.muted },
  captionText: { color: colors.text, fontSize: 13, fontWeight: '600', flex: 1 },
  error: { color: colors.text, textAlign: 'center', fontSize: 15, marginBottom: 16 },
  retry: { backgroundColor: colors.panel, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 10 },
  retryText: { color: colors.accent, fontWeight: '600' },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 40 },
});
