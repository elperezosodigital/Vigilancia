import { router, useFocusEffect } from 'expo-router';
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

type ViewToken = { key: string };

import { AlertsButton } from '../../components/AlertsButton';
import { LivePanel } from '../../components/LivePanel';
import { OfflineBanner, useConnection } from '../../lib/connection';
import { EXTERNAL_CAMERAS, openExternalApp, type ExternalCamera } from '../../lib/external';
import { authHeaders, fetchStats, snapshotUrl, type Camera } from '../../lib/frigate';
import { getPref, setPref } from '../../lib/prefs';
import { useSession } from '../../lib/session';
import { useSetup } from '../../lib/setup';
import { colors } from '../../lib/theme';
import { useViews } from '../../lib/views';

const ALL = 'Todas';
const STAR = '★ ';
// Mosaico liviano: solo se refrescan las fotos de las cámaras que están a la vista,
// y todo se pausa al salir de la pantalla o de la app. El video se abre al tocar una.
const REFRESH_MS = 3000;
const STATS_MS = 20000;

type Tile =
  | { kind: 'camera'; key: string; cam: Camera }
  | { kind: 'external'; key: string; ext: ExternalCamera };

export default function Mosaic() {
  const { session } = useSession();
  const { setup, error, reload } = useSetup();
  const { online, report } = useConnection();
  const [group, setGroup] = useState(ALL);
  const [stamp, setStamp] = useState(() => Date.now());
  const [down, setDown] = useState<Set<string>>(new Set());
  const [visibleKeys, setVisibleKeys] = useState<Set<string>>(new Set());
  const [live, setLive] = useState(true); // en vivo, o fotos cada 3 segundos (gasta menos datos)
  const frozen = useRef<Record<string, number>>({});
  const { width } = useWindowDimensions();
  const { views, rotateSeconds, kiosk, setKiosk } = useViews();

  // La pestaña elegida se recuerda entre aperturas.
  useEffect(() => {
    getPref('mosaicGroup', ALL).then(setGroup);
    getPref('mosaicLive', true).then(setLive);
  }, []);
  const chooseGroup = (g: string) => {
    setGroup(g);
    setPref('mosaicGroup', g);
  };

  const toggleLive = () => {
    setPref('mosaicLive', !live);
    setLive(!live);
  };

  // Al volver a esta pantalla se releen nombres y grupos (por si se cambiaron en Editar).
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  // Fotos y estado de las cámaras: solo mientras la pantalla está a la vista y la app abierta.
  useFocusEffect(
    useCallback(() => {
      let photos: ReturnType<typeof setInterval> | null = null;
      let stats: ReturnType<typeof setInterval> | null = null;
      const loadStats = async () => {
        if (!session) return;
        try {
          const s = await fetchStats(session);
          const off = new Set(
            Object.entries(s.cameras ?? {})
              .filter(([, c]) => (c.camera_fps ?? 0) < 0.5)
              .map(([n]) => n),
          );
          setDown(off);
          report(true);
        } catch {
          report(false);
        }
      };
      const start = () => {
        if (!photos && !live) photos = setInterval(() => setStamp(Date.now()), REFRESH_MS);
        if (!stats) {
          loadStats();
          stats = setInterval(loadStats, STATS_MS);
        }
      };
      const stop = () => {
        if (photos) clearInterval(photos);
        if (stats) clearInterval(stats);
        photos = stats = null;
      };
      start();
      const sub = AppState.addEventListener('change', (s) => (s === 'active' ? start() : stop()));
      return () => {
        stop();
        sub.remove();
      };
    }, [session, report, live]),
  );

  const tabs = useMemo(() => {
    const names = [ALL, ...(setup?.groups.map((g) => g.name) ?? [])];
    if (setup?.isAdmin) for (const e of EXTERNAL_CAMERAS) if (!names.includes(e.group)) names.push(e.group);
    for (const v of views) names.push(STAR + v.name);
    return names;
  }, [setup, views]);

  // Rotación: pasa sola de una pestaña a la siguiente cada N segundos.
  useFocusEffect(
    useCallback(() => {
      if (!rotateSeconds || tabs.length < 2) return;
      const t = setInterval(() => {
        setGroup((g) => tabs[(tabs.indexOf(g) + 1) % tabs.length] ?? ALL);
      }, rotateSeconds * 1000);
      return () => clearInterval(t);
    }, [rotateSeconds, tabs]),
  );

  useEffect(() => {
    if (setup && !tabs.includes(group)) setGroup(ALL);
  }, [tabs, group, setup]);

  const tiles = useMemo((): Tile[] => {
    if (!setup) return [];
    // Las Eufy son del dueño: solo las ve el usuario admin.
    const externals: Tile[] = setup.isAdmin
      ? EXTERNAL_CAMERAS.filter((e) => group === ALL || e.group === group).map((e) => ({
          kind: 'external',
          key: `ext:${e.id}`,
          ext: e,
        }))
      : [];
    let cams = setup.cameras;
    if (group.startsWith(STAR)) {
      const view = views.find((v) => STAR + v.name === group);
      const order = view?.cameras ?? [];
      cams = order.map((n) => cams.find((c) => c.name === n)).filter((c): c is Camera => !!c);
      return cams.map((c): Tile => ({ kind: 'camera', key: c.name, cam: c }));
    }
    if (group !== ALL) {
      const names = new Set(setup.groups.find((g) => g.name === group)?.cameras ?? []);
      cams = cams.filter((c) => names.has(c.name));
    }
    return [...cams.map((c): Tile => ({ kind: 'camera', key: c.name, cam: c })), ...externals];
  }, [setup, group, views]);

  const liveCams = useMemo(() => tiles.flatMap((t) => (t.kind === 'camera' ? [t.cam] : [])), [tiles]);
  const liveExternals = useMemo(() => tiles.flatMap((t) => (t.kind === 'external' ? [t.ext] : [])), [tiles]);

  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    setVisibleKeys(new Set(viewableItems.map((v) => String(v.key))));
  }).current;

  if (!session) return null;

  const columns = width >= 1100 ? 4 : width >= 700 ? 3 : width >= 380 ? 2 : 1;
  const gap = 8;
  const tileWidth = (width - gap * (columns + 1)) / columns;
  const imgHeight = Math.round(Math.min(720, (tileWidth * 9) / 16) * 2);

  // Una foto que no está a la vista se queda con la última que se pidió.
  const stampFor = (key: string) => {
    if (visibleKeys.has(key) || visibleKeys.size === 0) frozen.current[key] = stamp;
    return frozen.current[key] ?? stamp;
  };

  return (
    <View style={styles.flex}>
      <OfflineBanner />
      {kiosk ? (
        <Pressable style={styles.kioskExit} onLongPress={() => setKiosk(false)} delayLongPress={1500}>
          <Text style={styles.kioskExitText}>Pantalla fija · mantené apretado para salir</Text>
        </Pressable>
      ) : null}
      {kiosk ? null : (
        <View style={styles.tools}>
          <Pressable
            onPress={toggleLive}
            style={styles.tab}
            accessibilityLabel={live ? 'Viendo en vivo. Tocá para ver fotos' : 'Viendo fotos. Tocá para ver en vivo'}
          >
            <Text style={styles.tabText}>{live ? '● En vivo' : 'Fotos'}</Text>
          </Pressable>
          {setup?.isAdmin ? <AlertsButton session={session} /> : null}
          {setup?.isAdmin ? (
            <Pressable onPress={() => router.push('/editar')} style={styles.tab}>
              <Text style={styles.tabText}>Locaciones</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      {/* Una pestaña por locación: al elegirla se conectan solo sus cámaras. */}
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
          {tabs.map((t) => (
            <Pressable
              key={t}
              onPress={() => chooseGroup(t)}
              onLongPress={
                t.startsWith(STAR)
                  ? () => router.push({ pathname: '/vista', params: { nombre: t.slice(STAR.length) } })
                  : undefined
              }
              style={[styles.tab, group === t && styles.tabActive]}
            >
              <Text style={[styles.tabText, group === t && styles.tabTextActive]}>{t}</Text>
            </Pressable>
          ))}
          {kiosk ? null : (
            <Pressable onPress={() => router.push('/vista')} style={styles.tab} accessibilityLabel="Nuevo mosaico">
              <Text style={styles.tabText}>＋</Text>
            </Pressable>
          )}
        </ScrollView>
      </View>

      {error && !setup ? (
        <View style={styles.centered}>
          <Text style={styles.error}>{error}</Text>
          <Pressable style={styles.retry} onPress={error.includes('sesión') ? () => router.replace('/login') : reload}>
            <Text style={styles.retryText}>{error.includes('sesión') ? 'Entrar' : 'Reintentar'}</Text>
          </Pressable>
        </View>
      ) : !setup ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : live ? (
        <LivePanel session={session} cameras={liveCams} externals={liveExternals} columns={columns} />
      ) : (
        <FlatList
          key={columns}
          data={tiles}
          numColumns={columns}
          keyExtractor={(t) => t.key}
          contentContainerStyle={{ padding: gap / 2 }}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 10 }}
          ListEmptyComponent={<Text style={styles.empty}>No hay cámaras en esta locación.</Text>}
          renderItem={({ item: tile }) =>
            tile.kind === 'external' ? (
              <Pressable style={{ width: tileWidth, margin: gap / 2 }} onPress={() => openExternalApp(tile.ext)}>
                <View style={styles.tile}>
                  <View style={[styles.image, styles.sleepy]}>
                    <Text style={styles.externalIcon}>↗︎</Text>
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
                      <Text style={styles.sleepyIcon}>▶︎</Text>
                      <Text style={styles.sleepyText}>Solo en vivo · tocá para verla</Text>
                    </View>
                  ) : (
                    <>
                      <Image
                        style={styles.image}
                        resizeMode="cover"
                        fadeDuration={0}
                        source={{
                          uri: snapshotUrl(session, tile.cam.name, imgHeight, stampFor(tile.key)),
                          headers: authHeaders(session),
                          cache: 'reload',
                        }}
                      />
                      {online && down.has(tile.cam.name) ? (
                        <View style={[StyleSheet.absoluteFill, styles.noSignal]}>
                          <Text style={styles.noSignalTitle}>Sin señal</Text>
                          <Text style={styles.noSignalText}>Reintentando solo…</Text>
                        </View>
                      ) : null}
                    </>
                  )}
                  <View style={styles.caption}>
                    <View
                      style={[
                        styles.dot,
                        tile.cam.liveOnly && styles.dotSleepy,
                        down.has(tile.cam.name) && styles.dotDown,
                      ]}
                    />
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

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.bg },
  tools: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 8, paddingTop: 10 },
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
  tabText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  tabTextActive: { color: colors.onAccent },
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
  dotDown: { backgroundColor: colors.danger },
  dotExternal: { backgroundColor: colors.muted },
  noSignal: { backgroundColor: 'rgba(1,42,34,0.82)', alignItems: 'center', justifyContent: 'center', paddingBottom: 24 },
  noSignalTitle: { color: colors.text, fontWeight: '800', fontSize: 14 },
  noSignalText: { color: colors.muted, fontSize: 12, marginTop: 2 },
  sleepy: { alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 12, paddingBottom: 28 },
  sleepyIcon: { color: colors.solar, fontSize: 28 },
  sleepyText: { color: colors.muted, fontSize: 12, textAlign: 'center' },
  externalIcon: { color: colors.accent, fontSize: 24 },
  externalAction: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  captionText: { color: colors.text, fontSize: 13, fontWeight: '600', flex: 1 },
  error: { color: colors.text, textAlign: 'center', fontSize: 15, marginBottom: 16 },
  retry: { backgroundColor: colors.panel, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 10 },
  retryText: { color: colors.accent, fontWeight: '600' },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 40 },
  kioskExit: { paddingTop: 34, paddingBottom: 4, alignItems: 'center' },
  kioskExitText: { color: colors.muted, fontSize: 11 },
});
