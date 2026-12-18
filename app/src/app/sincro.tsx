import { useLocalSearchParams } from 'expo-router';
import { VideoView, useVideoPlayer, type VideoPlayer } from 'expo-video';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { timeText } from '../lib/format';
import { authHeaders, fetchRecordings, makeTimeMap, vodUrl } from '../lib/frigate';
import { useSession } from '../lib/session';
import { useSetup } from '../lib/setup';
import { colors } from '../lib/theme';

// Varias cámaras del mismo momento, sincronizadas: se mueven juntas y cada
// pocos segundos se corrige la que se adelanta o se atrasa.
const BEFORE = 60;
const AFTER = 30 * 60;
const MAX = 4;

type Map = ReturnType<typeof makeTimeMap>;
type Entry = { player: VideoPlayer; map: Map };

export default function Sincro() {
  const { session } = useSession();
  const { setup } = useSetup();
  const params = useLocalSearchParams<{ t?: string; cams?: string }>();
  const t0 = Number(params.t) || Math.floor(Date.now() / 1000) - 600;
  const [selected, setSelected] = useState<string[]>(() => (params.cams ?? '').split(',').filter(Boolean).slice(0, MAX));
  const [playing, setPlaying] = useState(true);
  const [now, setNow] = useState(t0);
  const registry = useRef<Record<string, Entry>>({});
  const { width } = useWindowDimensions();

  const start = t0 - BEFORE;
  const end = t0 + AFTER;
  const cams = useMemo(() => setup?.cameras.filter((c) => !c.liveOnly) ?? [], [setup]);

  const register = useCallback((name: string, e: Entry | null) => {
    if (e) registry.current[name] = e;
    else delete registry.current[name];
  }, []);

  // Corrección de desfase: la primera cámara manda.
  useEffect(() => {
    const id = setInterval(() => {
      const list = selected.map((n) => registry.current[n]).filter(Boolean);
      if (!list.length) return;
      const abs = list[0].map.toAbsolute(list[0].player.currentTime);
      setNow(abs);
      for (const e of list.slice(1)) {
        const target = e.map.toPlayer(abs);
        if (Math.abs(e.player.currentTime - target) > 1.5) e.player.currentTime = target;
      }
    }, 2000);
    return () => clearInterval(id);
  }, [selected]);

  const all = (fn: (e: Entry) => void) => selected.forEach((n) => registry.current[n] && fn(registry.current[n]));
  const jump = (delta: number) => {
    const first = registry.current[selected[0]];
    if (!first) return;
    const abs = first.map.toAbsolute(first.player.currentTime) + delta;
    all((e) => (e.player.currentTime = e.map.toPlayer(abs)));
    setNow(abs);
  };
  const toggle = () => {
    all((e) => (playing ? e.player.pause() : e.player.play()));
    setPlaying(!playing);
  };

  if (!session) return null;
  const cols = selected.length <= 1 ? 1 : 2;
  const tileW = (Math.min(width, 1200) - 8 * (cols + 1)) / cols;

  return (
    <ScrollView style={styles.flex} contentContainerStyle={{ paddingBottom: 30 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {cams.map((c) => {
          const on = selected.includes(c.name);
          return (
            <Pressable
              key={c.name}
              onPress={() => setSelected((s) => (on ? s.filter((x) => x !== c.name) : s.length >= MAX ? s : [...s, c.name]))}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{c.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Text style={styles.when}>{timeText(now)} · hasta {MAX} cámaras</Text>
      <View style={styles.grid}>
        {selected.map((name) => (
          <SyncTile
            key={name}
            name={name}
            label={cams.find((c) => c.name === name)?.label ?? name}
            width={tileW}
            start={start}
            end={end}
            target={t0}
            register={register}
          />
        ))}
      </View>
      {selected.length === 0 ? <Text style={styles.when}>Elegí las cámaras arriba.</Text> : null}
      <View style={styles.controls}>
        <Btn label="−10 s" onPress={() => jump(-10)} />
        <Btn label={playing ? 'Pausa' : 'Seguir'} onPress={toggle} wide />
        <Btn label="+10 s" onPress={() => jump(10)} />
        <Btn label="+1 min" onPress={() => jump(60)} />
      </View>
    </ScrollView>
  );
}

function SyncTile(props: {
  name: string;
  label: string;
  width: number;
  start: number;
  end: number;
  target: number;
  register: (name: string, e: Entry | null) => void;
}) {
  const { session } = useSession();
  const [map, setMap] = useState<Map | null>(null);
  const [empty, setEmpty] = useState(false);
  const source = session
    ? { uri: vodUrl(session, props.name, props.start, props.end), headers: authHeaders(session), contentType: 'hls' as const }
    : null;
  const player = useVideoPlayer(source, (p) => {
    p.muted = true;
  });

  useEffect(() => {
    if (!session) return;
    fetchRecordings(session, props.name, props.start, props.end)
      .then((segs) => {
        const m = makeTimeMap(segs, props.start, props.end);
        if (!m.parts.length) setEmpty(true);
        setMap(m);
      })
      .catch(() => setEmpty(true));
  }, [session, props.name, props.start, props.end]);

  useEffect(() => {
    if (!map) return;
    const sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') {
        player.currentTime = map.toPlayer(props.target);
        player.play();
      }
    });
    props.register(props.name, { player, map });
    return () => {
      sub.remove();
      props.register(props.name, null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, player]);

  return (
    <View style={[styles.tile, { width: props.width }]}>
      <View style={styles.video}>
        {empty ? (
          <Text style={styles.none}>Sin grabación en este momento</Text>
        ) : map ? (
          <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
        ) : (
          <ActivityIndicator color={colors.accent} />
        )}
      </View>
      <Text style={styles.label} numberOfLines={1}>
        {props.label}
      </Text>
    </View>
  );
}

function Btn({ label, onPress, wide }: { label: string; onPress: () => void; wide?: boolean }) {
  return (
    <Pressable onPress={onPress} style={[styles.btn, wide && { minWidth: 90 }]}>
      <Text style={styles.btnText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  chips: { padding: 8, gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  chipTextOn: { color: colors.onAccent },
  when: { color: colors.muted, textAlign: 'center', marginVertical: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 8, justifyContent: 'center' },
  tile: { backgroundColor: colors.tile, borderRadius: 10, overflow: 'hidden' },
  video: { width: '100%', aspectRatio: 16 / 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' },
  none: { color: colors.muted, fontSize: 12 },
  label: { color: colors.text, fontSize: 13, fontWeight: '600', padding: 6 },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 10, marginTop: 14 },
  btn: { backgroundColor: colors.panel, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center' },
  btnText: { color: colors.accent, fontWeight: '800' },
});
