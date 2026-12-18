import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { OfflineBanner, useConnection } from '../../lib/connection';
import {
  authHeaders,
  fetchReviews,
  labelName,
  markReviewed,
  reviewThumbUrl,
  type ReviewItem,
  type Severity,
} from '../../lib/frigate';
import { timeText } from '../../lib/format';
import { getPref, setPref } from '../../lib/prefs';
import { daySummary, type DaySummary } from '../../lib/avisos';
import { useSession } from '../../lib/session';
import { useSetup } from '../../lib/setup';
import { colors } from '../../lib/theme';
import { useUnread } from '../../lib/unread';

// Bandeja "Revisar": lo que pasó, agrupado por hora, con foto. Marcar como visto
// no borra nada; solo saca el evento de "Pendientes" para este usuario.

type Filters = {
  severity: Severity;
  pending: boolean;
  label: 'all' | 'person' | 'vehicle';
  group: string; // 'Todas' o el nombre de un grupo
  days: 1 | 3 | 7;
};

const DEFAULT_FILTERS: Filters = { severity: 'alert', pending: true, label: 'all', group: 'Todas', days: 1 };
const VEHICLES = ['car', 'truck', 'motorcycle', 'bus', 'bicycle'];

function sectionTitle(t: number): string {
  const d = new Date(t * 1000);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const day = sameDay(d, today)
    ? 'Hoy'
    : sameDay(d, yesterday)
      ? 'Ayer'
      : d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'short' });
  return `${day} · ${String(d.getHours()).padStart(2, '0')}:00`;
}

export default function Revisar() {
  const { session } = useSession();
  const [today, setToday] = useState<DaySummary | null>(null);
  // Resumen del día (lo cuenta el programa de avisos; si no está instalado, no se muestra).
  useFocusEffect(
    useCallback(() => {
      if (session) daySummary(session).then(setToday).catch(() => setToday(null));
    }, [session]),
  );
  const { setup } = useSetup();
  const { report } = useConnection();
  const { refresh: refreshCount } = useUnread();
  const [filters, setFilters] = useState<Filters | null>(null);
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La app recuerda los filtros elegidos.
  useEffect(() => {
    getPref('reviewFilters', DEFAULT_FILTERS).then((f) => setFilters({ ...DEFAULT_FILTERS, ...f }));
  }, []);
  const change = (patch: Partial<Filters>) => {
    setFilters((f) => {
      const next = { ...(f ?? DEFAULT_FILTERS), ...patch };
      setPref('reviewFilters', next);
      return next;
    });
  };

  const cameraLabel = useMemo(() => {
    const map = new Map((setup?.cameras ?? []).map((c) => [c.name, c.label]));
    return (name: string) => map.get(name) ?? name;
  }, [setup]);

  const load = useCallback(async () => {
    if (!session || !filters || !setup) return;
    setLoading(true);
    setError(null);
    try {
      const group = setup.groups.find((g) => g.name === filters.group);
      const labels = filters.label === 'person' ? ['person'] : filters.label === 'vehicle' ? VEHICLES : undefined;
      const list = await fetchReviews(session, {
        severity: filters.severity,
        reviewed: filters.pending ? 0 : undefined,
        cameras: group?.cameras,
        labels,
        after: Date.now() / 1000 - filters.days * 86400,
        limit: 300,
      });
      setItems(list.sort((a, b) => b.start_time - a.start_time));
      report(true);
    } catch {
      setError('No se pudieron traer los eventos.');
      report(false);
    } finally {
      setLoading(false);
    }
  }, [session, filters, setup, report]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const sections = useMemo(() => {
    const out: { title: string; data: ReviewItem[] }[] = [];
    for (const it of items ?? []) {
      const title = sectionTitle(it.start_time);
      const last = out[out.length - 1];
      if (last && last.title === title) last.data.push(it);
      else out.push({ title, data: [it] });
    }
    return out;
  }, [items]);

  const markAll = () => {
    if (!session || !items?.length) return;
    const ids = items.filter((i) => !i.has_been_reviewed).map((i) => i.id);
    if (!ids.length) return;
    Alert.alert('Marcar todo como visto', `${ids.length} eventos pasan a vistos. No se borra nada.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Marcar',
        onPress: async () => {
          try {
            await markReviewed(session, ids);
            await Promise.all([load(), refreshCount()]);
          } catch {
            Alert.alert('No se pudo', 'Probá de nuevo.');
          }
        },
      },
    ]);
  };

  if (!session || !filters) return null;
  const groupNames = ['Todas', ...(setup?.groups.map((g) => g.name) ?? [])];
  const pendingCount = (items ?? []).filter((i) => !i.has_been_reviewed).length;

  return (
    <View style={styles.flex}>
      <OfflineBanner />
      <View style={styles.filters}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          <Chip on={false} label="🔍 Buscar" onPress={() => router.push('/buscar')} />
          <View style={styles.sep} />
          <Chip on={filters.severity === 'alert'} label="Alertas" onPress={() => change({ severity: 'alert' })} />
          <Chip
            on={filters.severity === 'detection'}
            label="Detecciones"
            onPress={() => change({ severity: 'detection' })}
          />
          <View style={styles.sep} />
          <Chip on={filters.pending} label="Pendientes" onPress={() => change({ pending: true })} />
          <Chip on={!filters.pending} label="Todos" onPress={() => change({ pending: false })} />
          <View style={styles.sep} />
          <Chip on={filters.label === 'all'} label="Todo" onPress={() => change({ label: 'all' })} />
          <Chip on={filters.label === 'person'} label="Personas" onPress={() => change({ label: 'person' })} />
          <Chip on={filters.label === 'vehicle'} label="Vehículos" onPress={() => change({ label: 'vehicle' })} />
          <View style={styles.sep} />
          {([1, 3, 7] as const).map((d) => (
            <Chip key={d} on={filters.days === d} label={d === 1 ? '24 h' : `${d} días`} onPress={() => change({ days: d })} />
          ))}
        </ScrollView>
        {groupNames.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {groupNames.map((g) => (
              <Chip key={g} small on={filters.group === g} label={g} onPress={() => change({ group: g })} />
            ))}
          </ScrollView>
        ) : null}
        {today && today.total > 0 ? (
          <Text style={styles.today} numberOfLines={2}>
            Hoy: {today.lines.slice(0, 4).map((l) => `${l.count} ${l.label.toLowerCase()} en ${l.camera}`).join(', ')}
            {today.lines.length > 4 ? '…' : ''}
          </Text>
        ) : null}
        <View style={styles.summary}>
          <Text style={styles.summaryText}>
            {items === null ? ' ' : `${items.length} eventos · ${pendingCount} sin ver`}
          </Text>
          {pendingCount > 0 ? (
            <Pressable onPress={markAll} hitSlop={8}>
              <Text style={styles.link}>Marcar todo como visto</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {items === null ? (
        <View style={styles.center}>
          {error ? <Text style={styles.muted}>{error}</Text> : <ActivityIndicator color={colors.accent} />}
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(i) => i.id}
          stickySectionHeadersEnabled
          refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
          renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={styles.emptyTitle}>{filters.pending ? 'Nada pendiente' : 'Sin eventos'}</Text>
              <Text style={styles.muted}>
                {filters.pending ? 'Ya revisaste todo lo de este período.' : 'No hubo eventos con estos filtros.'}
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              style={styles.item}
              onPress={() => router.push({ pathname: '/evento/[id]', params: { id: item.id } })}
            >
              <Image
                source={{ uri: reviewThumbUrl(session, item), headers: authHeaders(session) }}
                style={styles.thumb}
              />
              <View style={styles.info}>
                <Text style={styles.camera} numberOfLines={1}>
                  {cameraLabel(item.camera)}
                </Text>
                <Text style={styles.labels} numberOfLines={1}>
                  {[...new Set([...(item.data.objects ?? []), ...(item.data.audio ?? [])])]
                    .map((l) => labelName(l.replace(/-verified$/, '')))
                    .join(' · ') || (item.severity === 'alert' ? 'Alerta' : 'Detección')}
                </Text>
                <Text style={styles.time}>
                  {timeText(item.start_time)}
                  {item.end_time ? ` · ${Math.max(1, Math.round(item.end_time - item.start_time))} s` : ' · en curso'}
                </Text>
              </View>
              {!item.has_been_reviewed ? <View style={styles.unread} /> : null}
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

function Chip(props: { on: boolean; label: string; onPress: () => void; small?: boolean }) {
  return (
    <Pressable onPress={props.onPress} style={[styles.chip, props.small && styles.chipSmall, props.on && styles.chipOn]}>
      <Text style={[styles.chipText, props.on && styles.chipTextOn]}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  filters: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 6, gap: 6 },
  row: { paddingHorizontal: 10, gap: 6, alignItems: 'center' },
  sep: { width: 1, height: 20, backgroundColor: colors.border, marginHorizontal: 4 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.panel,
  },
  chipSmall: { paddingVertical: 5 },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  chipTextOn: { color: colors.onAccent },
  summary: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 2 },
  summaryText: { color: colors.muted, fontSize: 12 },
  link: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  today: { color: colors.text, fontSize: 13, paddingHorizontal: 12, paddingTop: 4 },
  section: {
    color: colors.muted,
    backgroundColor: colors.bg,
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 12,
    paddingVertical: 6,
    textTransform: 'capitalize',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  thumb: { width: 112, height: 63, borderRadius: 8, backgroundColor: colors.tile },
  info: { flex: 1, gap: 2 },
  camera: { color: colors.text, fontSize: 15, fontWeight: '700' },
  labels: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  time: { color: colors.muted, fontSize: 12 },
  unread: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger },
  center: { alignItems: 'center', justifyContent: 'center', padding: 40, gap: 6, flex: 1 },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  muted: { color: colors.muted, textAlign: 'center' },
});
