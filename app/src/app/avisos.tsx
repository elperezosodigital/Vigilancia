import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import {
  PushSetupError,
  clearHome,
  loadAvisosPrefs,
  registerPush,
  saveAvisosPrefs,
  savedHome,
  savedPushToken,
  setHomeHere,
  testPush,
  unregisterPush,
  type AvisosPrefs,
  type Home,
} from '../lib/avisos';
import { AlertsButton } from '../components/AlertsButton';
import { api } from '../lib/frigate';
import { useSession } from '../lib/session';
import { useSetup } from '../lib/setup';
import { colors } from '../lib/theme';

const LABELS: [string, string][] = [
  ['person', 'Personas'],
  ['car', 'Autos'],
  ['motorcycle', 'Motos'],
  ['dog', 'Perros'],
  ['cat', 'Gatos'],
];

// Ajustes de avisos de ESTE teléfono (cada teléfono tiene los suyos en el server).
export default function AvisosScreen() {
  const { session } = useSession();
  const { setup } = useSetup();
  const [token, setToken] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<AvisosPrefs | null>(null);
  const [home, setHome] = useState<Home | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setHome(await savedHome());
      const t = await savedPushToken();
      if (t && session) {
        try {
          setPrefs(await loadAvisosPrefs(session, t));
          setToken(t);
        } catch (e) {
          setError(friendly(e));
        }
      }
      setBusy(false);
    })();
  }, [session]);

  if (!session) return null;

  const activate = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await registerPush(session);
      setToken(r.token);
      setPrefs(r.prefs);
    } catch (e) {
      setError(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  const update = async (patch: Partial<AvisosPrefs>) => {
    if (!token || !prefs) return;
    setPrefs({ ...prefs, ...patch });
    try {
      setPrefs(await saveAvisosPrefs(session, token, patch));
    } catch (e) {
      setError(friendly(e));
    }
  };

  if (busy && !prefs) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (!token || !prefs) {
    return (
      <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
        <Text style={styles.lead}>
          Recibí un aviso con la foto cuando una cámara ve una persona o un auto. Tocar el aviso abre el clip de ese momento.
        </Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Pressable style={styles.primary} onPress={activate}>
          <Text style={styles.primaryText}>Activar avisos en este teléfono</Text>
        </Pressable>
        {setup?.isAdmin ? <FrigatePagePush /> : null}
      </ScrollView>
    );
  }

  const nowSec = Date.now() / 1000;
  const muted = prefs.muteUntil > nowSec;
  const cams = setup?.cameras.filter((c) => !c.liveOnly) ?? [];
  const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {setup?.isAdmin ? (
        <View style={styles.row}>
          <View style={styles.flex1}>
            <Text style={styles.title}>Detección en el server</Text>
            <Text style={styles.note}>Apagada no avisa a ningún teléfono y no gasta procesador</Text>
          </View>
          <AlertsButton session={session} />
        </View>
      ) : null}
      <SwitchRow title="Avisos en este teléfono" note="Apagar sin borrar los ajustes" value={prefs.enabled} onChange={(v) => update({ enabled: v })} />

      <Text style={styles.section}>Silenciar</Text>
      <View style={styles.row}>
        <Text style={[styles.title, styles.flex1]}>{muted ? `Silenciado hasta las ${clock(prefs.muteUntil)}` : 'Silenciar por un rato'}</Text>
        {muted ? (
          <Chip label="Quitar" on onPress={() => update({ muteUntil: 0 })} />
        ) : (
          [1, 4, 8].map((h) => <Chip key={h} label={`${h} h`} onPress={() => update({ muteUntil: Math.floor(nowSec + h * 3600) })} />)
        )}
      </View>
      <View style={styles.row}>
        <View style={styles.flex1}>
          <Text style={styles.title}>Modo</Text>
          <Text style={styles.note}>En "Casa" no llega ningún aviso</Text>
        </View>
        <Chip label="Fuera" on={prefs.mode === 'fuera'} onPress={() => update({ mode: 'fuera' })} />
        <Chip label="Casa" on={prefs.mode === 'casa'} onPress={() => update({ mode: 'casa' })} />
      </View>
      <View style={styles.row}>
        <View style={styles.flex1}>
          <Text style={styles.title}>Cambiar solo al llegar a casa</Text>
          <Text style={styles.note}>
            {home ? 'Activado: "Casa" al llegar y "Fuera" al irte (150 m)' : 'Usa tu ubicación; marcalo estando en casa'}
          </Text>
        </View>
        <Chip
          label={home ? 'Quitar' : 'Estoy en casa'}
          on={!!home}
          onPress={async () => {
            try {
              if (home) {
                await clearHome();
                setHome(null);
              } else {
                setHome(await setHomeHere());
                await update({ mode: 'casa' });
              }
            } catch (e) {
              setError(friendly(e));
            }
          }}
        />
      </View>
      <SwitchRow
        title="Horas de silencio"
        note="Todos los días"
        value={prefs.quiet.on}
        onChange={(v) => update({ quiet: { ...prefs.quiet, on: v } })}
      />
      {prefs.quiet.on ? (
        <View style={styles.row}>
          <Text style={styles.note}>De</Text>
          <TimeInput value={prefs.quiet.from} onDone={(v) => update({ quiet: { ...prefs.quiet, from: v } })} />
          <Text style={styles.note}>a</Text>
          <TimeInput value={prefs.quiet.to} onDone={(v) => update({ quiet: { ...prefs.quiet, to: v } })} />
        </View>
      ) : null}

      <Text style={styles.section}>Qué avisar</Text>
      <View style={styles.row}>
        <Text style={[styles.title, styles.flex1]}>Tipo</Text>
        <Chip label="Solo alertas" on={prefs.severity === 'alert'} onPress={() => update({ severity: 'alert' })} />
        <Chip label="También detecciones" on={prefs.severity === 'all'} onPress={() => update({ severity: 'all' })} />
      </View>
      <View style={styles.wrapRow}>
        <Chip label="Todo" on={prefs.labels.length === 0} onPress={() => update({ labels: [] })} />
        {LABELS.map(([k, n]) => (
          <Chip key={k} label={n} on={prefs.labels.includes(k)} onPress={() => update({ labels: toggleIn(prefs.labels, k) })} />
        ))}
      </View>
      <View style={styles.row}>
        <View style={styles.flex1}>
          <Text style={styles.title}>Juntar repetidos</Text>
          <Text style={styles.note}>Mínimo entre avisos de la misma cámara</Text>
        </View>
        {[0, 60, 300, 900].map((s) => (
          <Chip key={s} label={s === 0 ? 'No' : s < 60 * 2 ? '1 min' : `${s / 60} min`} on={prefs.cooldown === s} onPress={() => update({ cooldown: s })} />
        ))}
      </View>

      <Text style={styles.section}>Cámaras</Text>
      <View style={styles.wrapRow}>
        <Chip label="Todas" on={prefs.cameras.length === 0} onPress={() => update({ cameras: [] })} />
        {cams.map((c) => (
          <Chip key={c.name} label={c.label} on={prefs.cameras.includes(c.name)} onPress={() => update({ cameras: toggleIn(prefs.cameras, c.name) })} />
        ))}
      </View>

      <Text style={styles.section}>Resumen</Text>
      <SwitchRow title="Resumen del día" note="Un aviso a la noche con lo que pasó" value={prefs.summary} onChange={(v) => update({ summary: v })} />

      <Pressable
        style={styles.secondary}
        onPress={async () => {
          try {
            await testPush(session, token);
            Alert.alert('Listo', 'Mandé un aviso de prueba. Debería llegar en unos segundos.');
          } catch (e) {
            setError(friendly(e));
          }
        }}
      >
        <Text style={styles.secondaryText}>Mandar aviso de prueba</Text>
      </Pressable>
      <Pressable
        style={styles.secondary}
        onPress={async () => {
          try {
            await unregisterPush(session, token);
          } catch {}
          setToken(null);
          setPrefs(null);
        }}
      >
        <Text style={[styles.secondaryText, { color: colors.danger }]}>Dejar de recibir avisos aquí</Text>
      </Pressable>
      {setup?.isAdmin ? <FrigatePagePush /> : null}
    </ScrollView>
  );
}

// Plan B (punto 9): los avisos de la propia página de Frigate, instalada en el teléfono.
// No traen foto en iPhone, pero no dependen de Apple Developer ni de Firebase.
function FrigatePagePush() {
  const { session } = useSession();
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!session) return null;
  const turnOn = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setErr('Poné un correo válido (Frigate lo pide para los avisos web).');
      return;
    }
    setErr(null);
    try {
      await api(session, '/api/config/set', {
        method: 'PUT',
        body: { requires_restart: 1, config_data: { notifications: { enabled: true, email: email.trim() } } },
      });
      await api(session, '/api/restart', { method: 'POST' }).catch(() => undefined);
      setDone(true);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <View style={{ marginTop: 28 }}>
      <Text style={styles.section}>Plan B: avisos de la página de Frigate</Text>
      <View style={[styles.wrapRow, { flexDirection: 'column', alignItems: 'stretch' }]}>
        <Text style={styles.note}>
          Sirve mientras no estén listos los avisos de la app. Sin foto en iPhone. Frigate se reinicia unos 30 segundos.
        </Text>
        {done ? (
          <Text style={[styles.title, { marginTop: 8 }]}>
            Listo. Ahora en el teléfono: abrí {session.server} en Safari o Chrome, tocá Compartir {'>'} "Agregar a inicio", abrí ese ícono,
            entrá, y en Ajustes {'>'} Notificaciones activá "Recibir notificaciones".
          </Text>
        ) : (
          <>
            <TextInput
              style={[styles.time, { textAlign: 'left', marginTop: 8 }]}
              placeholder="Tu correo (lo pide Frigate)"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />
            {err ? <Text style={[styles.error, { padding: 0, marginTop: 6 }]}>{err}</Text> : null}
            <Pressable style={[styles.secondary, { marginHorizontal: 0 }]} onPress={turnOn}>
              <Text style={styles.secondaryText}>Encender avisos de Frigate</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

function friendly(e: unknown): string {
  if (e instanceof PushSetupError) return e.message;
  const m = (e as Error)?.message ?? '';
  if (/404|No existe/.test(m)) return 'El server todavía no tiene el programa de avisos. Corré git pull y .\\instalar.ps1 en el server.';
  if (/registrado/.test(m)) return 'Este teléfono no está registrado. Volvé a activar los avisos.';
  return m || 'No se pudo hablar con el server.';
}

const clock = (s: number) => new Date(s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function TimeInput({ value, onDone }: { value: string; onDone: (v: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <TextInput
      style={styles.time}
      value={text}
      onChangeText={setText}
      keyboardType="numbers-and-punctuation"
      maxLength={5}
      onEndEditing={() => {
        const m = text.match(/^(\d{1,2}):?(\d{2})$/);
        if (m && +m[1] < 24 && +m[2] < 60) onDone(`${m[1].padStart(2, '0')}:${m[2]}`);
        else setText(value);
      }}
    />
  );
}

function SwitchRow(p: { title: string; note?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.row}>
      <View style={styles.flex1}>
        <Text style={styles.title}>{p.title}</Text>
        {p.note ? <Text style={styles.note}>{p.note}</Text> : null}
      </View>
      <Switch value={p.value} onValueChange={p.onChange} trackColor={{ true: colors.accent, false: colors.border }} thumbColor={colors.text} />
    </View>
  );
}

function Chip(p: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={p.onPress} style={[styles.chip, p.on && styles.chipOn]}>
      <Text style={[styles.chipText, p.on && styles.chipTextOn]}>{p.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  content: { paddingBottom: 40, maxWidth: 720, width: '100%', alignSelf: 'center' },
  lead: { color: colors.text, fontSize: 16, lineHeight: 22, padding: 16 },
  error: { color: colors.danger, padding: 16, fontSize: 14 },
  section: { color: colors.muted, fontWeight: '800', fontSize: 13, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.panel,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12, backgroundColor: colors.panel },
  title: { color: colors.text, fontSize: 16 },
  note: { color: colors.muted, fontSize: 12, marginTop: 2 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  chipTextOn: { color: colors.onAccent },
  time: { color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, minWidth: 70, textAlign: 'center' },
  primary: { margin: 16, backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  primaryText: { color: colors.onAccent, fontWeight: '800', fontSize: 16 },
  secondary: { marginHorizontal: 16, marginTop: 16, borderRadius: 12, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: colors.border },
  secondaryText: { color: colors.accent, fontWeight: '700' },
});
