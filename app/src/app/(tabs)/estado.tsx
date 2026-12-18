import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { OfflineBanner, useConnection } from '../../lib/connection';
import { bytesText } from '../../lib/format';
import { fetchStats, type Stats } from '../../lib/frigate';
import { useSession } from '../../lib/session';
import { useSetup } from '../../lib/setup';
import { colors } from '../../lib/theme';

// Salud del sistema: qué cámaras están caídas, espacio en disco y carga del server.
const EVERY_MS = 15000;

function uptimeText(s?: number): string {
  if (!s) return '—';
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}

export default function Estado() {
  const { session } = useSession();
  const { setup } = useSetup();
  const { report } = useConnection();
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(false);
  const [updated, setUpdated] = useState<Date | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    try {
      setStats(await fetchStats(session));
      setUpdated(new Date());
      report(true);
    } catch {
      report(false);
    } finally {
      setLoading(false);
    }
  }, [session, report]);

  useFocusEffect(
    useCallback(() => {
      load();
      const t = setInterval(load, EVERY_MS);
      return () => clearInterval(t);
    }, [load]),
  );

  const allowed = new Set(setup?.cameras.map((c) => c.name) ?? []);
  const labelOf = (n: string) => setup?.cameras.find((c) => c.name === n)?.label ?? n;
  const cams = Object.entries(stats?.cameras ?? {})
    .filter(([n]) => allowed.has(n))
    .map(([n, c]) => ({ name: n, label: labelOf(n), fps: c.camera_fps ?? 0, det: c.detection_fps ?? 0 }))
    .sort((a, b) => (a.fps > 0.5 ? 1 : 0) - (b.fps > 0.5 ? 1 : 0) || a.label.localeCompare(b.label));
  const downCount = cams.filter((c) => c.fps < 0.5).length;

  const storage = Object.entries(stats?.service?.storage ?? {}).find(([path]) => path.includes('recordings'))?.[1];
  const usedPct = storage?.total ? Math.round(((storage.used ?? 0) / storage.total) * 100) : null;
  const system = stats?.cpu_usages?.['frigate.full_system'];
  const inference = Object.values(stats?.detectors ?? {})[0]?.inference_speed;

  return (
    <View style={styles.flex}>
      <OfflineBanner />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
      >
        <View style={styles.cards}>
          <Card
            title="Cámaras"
            value={stats ? `${cams.length - downCount} de ${cams.length}` : '—'}
            note={downCount ? `${downCount} sin señal` : 'Todas andando'}
            bad={downCount > 0}
          />
          <Card
            title="Disco"
            value={usedPct !== null ? `${usedPct}%` : '—'}
            note={storage?.free !== undefined ? `Quedan ${bytesText(storage.free)}` : ''}
            bad={usedPct !== null && usedPct > 90}
          />
          <Card
            title="Procesador"
            value={system?.cpu ? `${Math.round(Number(system.cpu))}%` : '—'}
            note={system?.mem ? `Memoria ${Math.round(Number(system.mem))}%` : ''}
            bad={!!system?.cpu && Number(system.cpu) > 90}
          />
          <Card
            title="Detección"
            value={inference ? `${Math.round(inference)} ms` : '—'}
            note={`Encendido hace ${uptimeText(stats?.service?.uptime)}`}
          />
        </View>

        <Text style={styles.section}>Cámaras</Text>
        {cams.map((c) => (
          <View key={c.name} style={styles.row}>
            <View style={[styles.dot, c.fps < 0.5 && styles.dotDown]} />
            <Text style={styles.name}>{c.label}</Text>
            <Text style={[styles.value, c.fps < 0.5 && styles.down]}>
              {c.fps < 0.5 ? 'Sin señal' : `${Math.round(c.fps)} cuadros/s`}
            </Text>
          </View>
        ))}
        <Text style={styles.footer}>
          {stats?.service?.version ? `Frigate ${stats.service.version}` : ''}
          {updated ? ` · actualizado ${updated.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}
        </Text>
      </ScrollView>
    </View>
  );
}

function Card(props: { title: string; value: string; note?: string; bad?: boolean }) {
  return (
    <View style={[styles.card, props.bad && styles.cardBad]}>
      <Text style={styles.cardTitle}>{props.title}</Text>
      <Text style={[styles.cardValue, props.bad && styles.down]}>{props.value}</Text>
      {props.note ? <Text style={styles.cardNote}>{props.note}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 12, paddingBottom: 40, maxWidth: 900, width: '100%', alignSelf: 'center' },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: colors.panel,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardBad: { borderColor: colors.danger },
  cardTitle: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  cardValue: { color: colors.text, fontSize: 24, fontWeight: '800', marginTop: 4 },
  cardNote: { color: colors.muted, fontSize: 12, marginTop: 2 },
  section: { color: colors.muted, fontWeight: '800', fontSize: 13, marginTop: 18, marginBottom: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.accent },
  dotDown: { backgroundColor: colors.danger },
  name: { flex: 1, color: colors.text, fontSize: 15 },
  value: { color: colors.muted, fontSize: 13 },
  down: { color: colors.danger, fontWeight: '700' },
  footer: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: 16 },
});
