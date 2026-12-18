import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';

import { VideoPanel } from '../../components/VideoPanel';
import { timeText } from '../../lib/format';
import {
  authHeaders,
  fetchRecordings,
  fetchReviews,
  makeTimeMap,
  rangeClipUrl,
  vodUrl,
  type RecordingSegment,
  type ReviewItem,
} from '../../lib/frigate';
import { useSession } from '../../lib/session';
import { useSetup } from '../../lib/setup';
import { downloadAndShare, stampForFile } from '../../lib/share';
import { colors } from '../../lib/theme';

// Grabación de una cámara por hora, con una línea de tiempo que marca dónde hubo
// alertas (rojo) y detecciones (amarillo). Tocar la línea salta a ese momento.

const HOUR = 3600;

function startOfDay(t: number): number {
  const d = new Date(t * 1000);
  d.setHours(0, 0, 0, 0);
  return d.getTime() / 1000;
}

function dayTitle(dayStart: number): string {
  const today = startOfDay(Date.now() / 1000);
  if (dayStart === today) return 'Hoy';
  if (dayStart === today - 86400) return 'Ayer';
  return new Date(dayStart * 1000).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'short' });
}

export default function Grabacion() {
  const { name, t } = useLocalSearchParams<{ name: string; t?: string }>();
  const { session } = useSession();
  const { setup } = useSetup();
  const initial = t ? Number(t) : Date.now() / 1000 - 5 * 60;
  const [day, setDay] = useState(() => startOfDay(initial));
  const [hour, setHour] = useState(() => new Date(initial * 1000).getHours());
  const [focus, setFocus] = useState<number | null>(t ? Number(t) : null); // momento a mostrar al cargar
  const [events, setEvents] = useState<ReviewItem[]>([]);
  const [segments, setSegments] = useState<RecordingSegment[] | null>(null);
  const [playerTime, setPlayerTime] = useState(0);
  const [seek, setSeek] = useState<{ at: number; n: number } | null>(null);
  const [barWidth, setBarWidth] = useState(1);
  const [sharing, setSharing] = useState(false);

  // "Ahora" se actualiza cada 30 s, no en cada dibujo (si no, se recargaría sin parar).
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), 30000);
    return () => clearInterval(id);
  }, []);
  const start = day + hour * HOUR;
  const end = Math.min(start + HOUR, now);
  const label = setup?.cameras.find((c) => c.name === name)?.label ?? name;

  // Eventos del día (para las marcas de cada hora) y pedazos grabados de la hora elegida.
  useEffect(() => {
    if (!session || !name) return;
    Promise.all([
      fetchReviews(session, { cameras: [name], after: day, before: day + 86400, limit: 500 }),
    ])
      .then(([r]) => setEvents(r))
      .catch(() => setEvents([]));
  }, [session, name, day]);

  useEffect(() => {
    if (!session || !name) return;
    setSegments(null);
    fetchRecordings(session, name, start, end)
      .then(setSegments)
      .catch(() => setSegments([]));
  }, [session, name, start, end]);

  const map = useMemo(() => makeTimeMap(segments ?? [], start, end), [segments, start, end]);
  const absNow = map.toAbsolute(playerTime);

  const source = useMemo(
    () =>
      session && name && segments && segments.length
        ? { uri: vodUrl(session, name, start, end), headers: authHeaders(session), contentType: 'hls' as const }
        : null,
    [session, name, start, end, segments],
  );

  const startAt = focus && focus >= start && focus < end ? map.toPlayer(focus - 5) : undefined;

  const hourCounts = useMemo(() => {
    const counts = Array.from({ length: 24 }, () => ({ alert: 0, detection: 0 }));
    for (const e of events) {
      const h = new Date(e.start_time * 1000).getHours();
      if (new Date(e.start_time * 1000).toDateString() === new Date(day * 1000).toDateString()) counts[h][e.severity]++;
    }
    return counts;
  }, [events, day]);

  const hourEvents = events.filter((e) => e.start_time < end && (e.end_time ?? now) > start);

  const jump = useCallback(
    (abs: number) => setSeek({ at: map.toPlayer(Math.max(start, abs - 3)), n: Date.now() }),
    [map, start],
  );

  const onBarPress = (e: GestureResponderEvent) => {
    const frac = Math.min(1, Math.max(0, e.nativeEvent.locationX / barWidth));
    jump(start + frac * HOUR);
  };

  const changeDay = (delta: number) => {
    const next = day + delta * 86400;
    if (next > startOfDay(now)) return;
    setDay(next);
    setFocus(null);
    if (next === startOfDay(now)) setHour(Math.min(hour, new Date().getHours()));
  };

  const shareMinute = async () => {
    if (!session || !name) return;
    setSharing(true);
    try {
      await downloadAndShare(
        session,
        rangeClipUrl(session, name, absNow - 30, Math.min(now, absNow + 30)),
        `${name}_${stampForFile(absNow)}.mp4`,
      );
    } catch (e) {
      Alert.alert('No se pudo compartir', e instanceof Error ? e.message : 'Probá de nuevo.');
    } finally {
      setSharing(false);
    }
  };

  if (!session || !name) return null;
  const pos = (abs: number) => `${Math.min(100, Math.max(0, ((abs - start) / HOUR) * 100))}%` as const;
  const isToday = day === startOfDay(now);

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: label }} />
      {source ? (
        <VideoPanel key={source.uri} source={source} startAt={startAt} onTime={setPlayerTime} seekTo={seek} />
      ) : (
        <View style={styles.empty}>
          {segments === null ? (
            <ActivityIndicator color={colors.accent} />
          ) : (
            <Text style={styles.muted}>No hay grabación en esta hora.</Text>
          )}
        </View>
      )}

      {/* Línea de tiempo de la hora elegida */}
      <View style={styles.block}>
        <View style={styles.rowBetween}>
          <Text style={styles.small}>{timeText(start)}</Text>
          <Text style={styles.now}>{source ? timeText(absNow) : ''}</Text>
          <Text style={styles.small}>{timeText(start + HOUR)}</Text>
        </View>
        <Pressable
          onPress={onBarPress}
          onLayout={(e: LayoutChangeEvent) => setBarWidth(e.nativeEvent.layout.width)}
          style={styles.bar}
        >
          {map.parts.map((p, i) => (
            <View key={i} style={[styles.rec, { left: pos(p.a), width: `${((p.b - p.a) / HOUR) * 100}%` }]} />
          ))}
          {hourEvents.map((e) => (
            <View
              key={e.id}
              style={[
                styles.mark,
                e.severity === 'alert' ? styles.markAlert : styles.markDetection,
                { left: pos(e.start_time) },
              ]}
            />
          ))}
          {source ? <View style={[styles.cursor, { left: pos(absNow) }]} /> : null}
        </Pressable>
        <Text style={styles.small}>Verde: grabado · Rojo: alerta · Amarillo: detección. Tocá la línea para saltar.</Text>
      </View>

      {/* Eventos de la hora, para saltar directo */}
      {hourEvents.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {hourEvents
            .slice()
            .sort((a, b) => a.start_time - b.start_time)
            .map((e) => (
              <Pressable
                key={e.id}
                style={[styles.chip, e.severity === 'alert' && styles.chipAlert]}
                onPress={() => jump(e.start_time)}
                onLongPress={() => router.push({ pathname: '/evento/[id]', params: { id: e.id } })}
              >
                <Text style={styles.chipText}>{timeText(e.start_time)}</Text>
              </Pressable>
            ))}
        </ScrollView>
      ) : null}

      <View style={styles.block}>
        <View style={styles.rowBetween}>
          <Pressable onPress={() => changeDay(-1)} hitSlop={8}>
            <Text style={styles.link}>‹ Día anterior</Text>
          </Pressable>
          <Text style={styles.day}>{dayTitle(day)}</Text>
          <Pressable onPress={() => changeDay(1)} hitSlop={8} disabled={isToday}>
            <Text style={[styles.link, isToday && styles.off]}>Día siguiente ›</Text>
          </Pressable>
        </View>
        <View style={styles.hours}>
          {hourCounts.map((c, h) => {
            const future = isToday && h > new Date().getHours();
            return (
              <Pressable
                key={h}
                disabled={future}
                onPress={() => {
                  setHour(h);
                  setFocus(null);
                }}
                style={[styles.hour, h === hour && styles.hourOn, future && styles.off]}
              >
                <Text style={[styles.hourText, h === hour && styles.hourTextOn]}>{String(h).padStart(2, '0')}</Text>
                <View style={styles.dots}>
                  {c.alert ? <View style={[styles.dot, styles.markAlert]} /> : null}
                  {c.detection ? <View style={[styles.dot, styles.markDetection]} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      {source ? (
        <Pressable style={styles.action} onPress={shareMinute} disabled={sharing}>
          {sharing ? (
            <ActivityIndicator color={colors.accent} />
          ) : (
            <Text style={styles.actionText}>Compartir 1 minuto alrededor de este momento</Text>
          )}
        </Pressable>
      ) : null}
      {source ? (
        <Pressable
          style={styles.action}
          onPress={() => router.push({ pathname: '/sincro', params: { t: String(Math.floor(absNow)), cams: name } })}
        >
          <Text style={styles.actionText}>Ver otras cámaras en este mismo momento</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  content: { paddingBottom: 40, maxWidth: 900, width: '100%', alignSelf: 'center' },
  empty: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  muted: { color: colors.muted },
  block: { paddingHorizontal: 14, paddingVertical: 8, gap: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  small: { color: colors.muted, fontSize: 12 },
  now: { color: colors.text, fontWeight: '800' },
  bar: {
    height: 34,
    borderRadius: 8,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  rec: { position: 'absolute', top: 0, bottom: 0, backgroundColor: '#0E7A4C' },
  mark: { position: 'absolute', top: 4, bottom: 4, width: 3, borderRadius: 2, marginLeft: -1 },
  markAlert: { backgroundColor: colors.danger },
  markDetection: { backgroundColor: colors.solar },
  cursor: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: colors.text, marginLeft: -1 },
  chips: { paddingHorizontal: 14, gap: 6 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.solar,
  },
  chipAlert: { borderColor: colors.danger },
  chipText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  link: { color: colors.accent, fontWeight: '700' },
  off: { opacity: 0.3 },
  day: { color: colors.text, fontWeight: '800', textTransform: 'capitalize' },
  hours: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  hour: {
    width: '14.5%',
    minWidth: 44,
    alignItems: 'center',
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  hourOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  hourText: { color: colors.text, fontWeight: '700' },
  hourTextOn: { color: colors.onAccent },
  dots: { flexDirection: 'row', gap: 3, height: 6, marginTop: 3 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  action: {
    marginHorizontal: 14,
    marginTop: 8,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionText: { color: colors.accent, fontWeight: '700' },
});
