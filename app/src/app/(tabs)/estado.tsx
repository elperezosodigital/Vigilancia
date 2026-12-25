import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { OfflineBanner, useConnection } from '../../lib/connection';
import { bytesText } from '../../lib/format';
import { fetchCpu, fetchStats, type CpuReport, type Stats } from '../../lib/frigate';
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
  const [cpu, setCpu] = useState<CpuReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [updated, setUpdated] = useState<Date | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    // Si el server todavía no mide el procesador, queda el dato de Frigate.
    if (setup?.isAdmin) fetchCpu(session).then(setCpu, () => setCpu(null));
    try {
      setStats(await fetchStats(session));
      setUpdated(new Date());
      report(true);
    } catch {
      report(false);
    } finally {
      setLoading(false);
    }
  }, [session, report, setup?.isAdmin]);

  useFocusEffect(
    useCallback(() => {
      load();
      const t = setInterval(load, EVERY_MS);
      return () => clearInterval(t);
    }, [load]),
  );

  const allowed = new Set(setup?.cameras.filter((c) => !c.liveOnly).map((c) => c.name) ?? []);
  const labelOf = (n: string) => setup?.cameras.find((c) => c.name === n)?.label ?? n;
  const cams = Object.entries(stats?.cameras ?? {})
    .filter(([n]) => allowed.has(n))
    .map(([n, c]) => ({ name: n, label: labelOf(n), fps: c.camera_fps ?? 0, det: c.detection_fps ?? 0 }))
    .sort((a, b) => (a.fps > 0.5 ? 1 : 0) - (b.fps > 0.5 ? 1 : 0) || a.label.localeCompare(b.label));
  const downCount = cams.filter((c) => c.fps < 0.5).length;

  const storage = Object.entries(stats?.service?.storage ?? {}).find(([path]) => path.includes('recordings'))?.[1];
  const usedPct = storage?.total ? Math.round(((storage.used ?? 0) / storage.total) * 100) : null;
  const system = stats?.cpu_usages?.['frigate.full_system'];
  const live = cpu && !cpu.stale ? cpu : null;
  const load100 = live ? live.cpu : system?.cpu ? Number(system.cpu) : null;
  const mem = live ? live.mem : system?.mem ? Number(system.mem) : null;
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
            title="Cámaras que detectan"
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
            value={load100 !== null ? `${Math.round(load100)}%` : '—'}
            note={mem !== null ? `Memoria ${Math.round(mem)}%` : ''}
            bad={load100 !== null && load100 > 90}
          />
          <Card
            title="Detección"
            value={inference ? `${Math.round(inference)} ms` : '—'}
            note={`Encendido hace ${uptimeText(stats?.service?.uptime)}`}
          />
        </View>

        {cpu ? <CpuPanel cpu={cpu} /> : null}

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

const CONTAINER_NAMES: Record<string, string> = {
  frigate: 'Frigate (grabar y detectar)',
  'wyze-bridge': 'Puente de Wyze',
  'eufy-bridge': 'Puente de Eufy',
  avisos: 'Avisos',
};

const hour = (t: number) => new Date(t * 1000).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });

function CpuPanel({ cpu }: { cpu: CpuReport }) {
  const measured = cpu.history.filter((h) => h.max !== null);
  const peak = measured.length ? Math.max(...measured.map((h) => h.max ?? 0)) : null;
  return (
    <>
      <Text style={styles.section}>Uso del procesador (100% = los {cpu.cores} núcleos)</Text>
      {cpu.stale ? <Text style={styles.warn}>La última medida es de las {hour(cpu.at)}. El server dejó de medir.</Text> : null}
      {!cpu.dockerOk ? <Text style={styles.warn}>Docker no respondió en la última medida.</Text> : null}
      <View
        style={styles.chart}
        accessible
        accessibilityLabel={peak !== null ? `Últimas 24 horas, pico de ${peak}%` : 'Sin historia todavía'}
      >
        {cpu.history.map((h) => (
          <View key={h.t} style={styles.slot}>
            <View style={[styles.bar, { height: `${h.avg ?? 0}%` }, (h.avg ?? 0) > 90 && styles.dotDown]} />
          </View>
        ))}
      </View>
      <View style={styles.chartFoot}>
        <Text style={styles.cardNote}>Hace 24 h</Text>
        <Text style={styles.cardNote}>{peak !== null ? `Pico ${peak}%` : ''}</Text>
        <Text style={styles.cardNote}>Ahora</Text>
      </View>
      <CpuRow name="Todo Docker" value={cpu.docker} />
      {cpu.containers.map((c) => (
        <CpuRow key={c.name} name={CONTAINER_NAMES[c.name] ?? c.name} value={c.cpu} indent />
      ))}
      {cpu.programs.map((p) => (
        <CpuRow key={p.name} name={p.name} value={p.cpu} />
      ))}
    </>
  );
}

function CpuRow({ name, value, indent }: { name: string; value: number; indent?: boolean }) {
  return (
    <View style={[styles.row, indent && styles.indent]}>
      <Text style={styles.name}>{name}</Text>
      <Text style={styles.value}>{value.toFixed(1)}%</Text>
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
  warn: { color: colors.danger, fontSize: 13, marginBottom: 6 },
  chart: {
    height: 90,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    backgroundColor: colors.panel,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 8,
  },
  slot: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { backgroundColor: colors.accent, borderRadius: 2 },
  chartFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, marginBottom: 6 },
  indent: { paddingLeft: 18 },
  footer: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: 16 },
});
