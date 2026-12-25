import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { useLock } from '../../lib/lock';
import { useSession } from '../../lib/session';
import { useSetup } from '../../lib/setup';
import { colors } from '../../lib/theme';
import { checkAndDownload, restartApp, versionText } from '../../lib/updates';
import { useViews } from '../../lib/views';

// Ajustes. Lo que solo puede hacer el admin (Editar, Usuarios, Frigate completo)
// no aparece para los usuarios de una locación.
export default function Mas() {
  const { session, signOut } = useSession();
  const { setup } = useSetup();
  const lock = useLock();
  const [checking, setChecking] = useState(false);
  const { rotateSeconds, setRotateSeconds, setKiosk } = useViews();
  const isAdmin = !!setup?.isAdmin;

  const toggleLock = async (on: boolean) => {
    if (!lock.available) {
      Alert.alert('No disponible', 'Este teléfono no tiene Face ID ni huella configurados.');
      return;
    }
    await lock.setEnabled(on);
  };

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
      {isAdmin ? (
        <>
          <Text style={styles.section}>Cámaras</Text>
          <Row title="Locaciones y nombres" note="Ordenar las cámaras por casa y renombrarlas" onPress={() => router.push('/editar')} />
          <Row title="Usuarios" note="Accesos por locación, solo para mirar" onPress={() => router.push('/usuarios')} />
          <Row title="Frigate completo" note="La página de Frigate, para ajustes avanzados" onPress={() => router.push('/frigate')} />
        </>
      ) : null}

      <Text style={styles.section}>Avisos</Text>
      <Row title="Avisos al teléfono" note="Qué cámaras, silenciar, modo Casa, resumen del día" onPress={() => router.push('/avisos')} />

      <Text style={styles.section}>Mosaico</Text>
      <Row title="Nuevo mosaico" note="Elegí cámaras sueltas; mantené apretada su pestaña ★ para cambiarlo" onPress={() => router.push('/vista')} />
      <View style={styles.row}>
        <View style={styles.flex1}>
          <Text style={styles.title}>Rotar pestañas</Text>
          <Text style={styles.note}>Pasa solo de un grupo al siguiente</Text>
        </View>
        {[0, 10, 30, 60].map((s) => (
          <Pressable key={s} onPress={() => setRotateSeconds(s)} style={[styles.chip, rotateSeconds === s && styles.chipOn]}>
            <Text style={[styles.chipText, rotateSeconds === s && styles.chipTextOn]}>{s === 0 ? 'No' : `${s} s`}</Text>
          </Pressable>
        ))}
      </View>
      <Row
        title="Pantalla fija"
        note="Para una tablet en la pared: solo el mosaico y la pantalla no se apaga"
        onPress={() => {
          setKiosk(true);
          router.navigate('/');
        }}
      />

      <Text style={styles.section}>Seguridad</Text>
      <View style={styles.row}>
        <View style={styles.flex1}>
          <Text style={styles.title}>Pedir Face ID o huella</Text>
          <Text style={styles.note}>Al abrir la app y al volver después de 30 segundos</Text>
        </View>
        <Switch
          value={lock.enabled}
          onValueChange={toggleLock}
          trackColor={{ true: colors.accent, false: colors.border }}
          thumbColor={colors.text}
        />
      </View>

      <Text style={styles.section}>App</Text>
      <Row
        title={checking ? 'Buscando…' : 'Buscar actualización'}
        note={versionText()}
        onPress={async () => {
          if (checking) return;
          setChecking(true);
          try {
            const r = await checkAndDownload();
            if (r === 'ready')
              Alert.alert('Hay una mejora', 'Ya se bajó. La app se reinicia para usarla.', [
                { text: 'Después', style: 'cancel' },
                { text: 'Reiniciar', onPress: () => restartApp() },
              ]);
            else if (r === 'none') Alert.alert('Al día', 'Ya tenés la última versión.');
            else Alert.alert('No disponible', 'Esta versión se compiló sin actualizaciones. Las próximas desde TestFlight o el APK ya las traen.');
          } catch (e) {
            Alert.alert('No se pudo revisar', (e as Error).message);
          } finally {
            setChecking(false);
          }
        }}
      />

      <Text style={styles.section}>Cuenta</Text>
      <View style={styles.row}>
        <View style={styles.flex1}>
          <Text style={styles.title}>{setup?.profile.username ?? session?.user}</Text>
          <Text style={styles.note}>
            {isAdmin ? 'Administrador' : `Ve ${setup?.cameras.length ?? 0} cámaras`} · {session?.server.replace(/^https?:\/\//, '')}
          </Text>
        </View>
      </View>
      <Pressable
        style={styles.row}
        onPress={() =>
          Alert.alert('Cerrar sesión', 'Vas a tener que poner la clave de nuevo para entrar.', [
            { text: 'Cancelar', style: 'cancel' },
            {
              text: 'Cerrar sesión',
              style: 'destructive',
              onPress: async () => {
                await signOut();
                router.replace('/login');
              },
            },
          ])
        }
      >
        <Text style={[styles.title, styles.danger]}>Cerrar sesión</Text>
      </Pressable>
      <Text style={styles.footer}>Vigilancia · hecho por El Perezoso Digital</Text>
    </ScrollView>
  );
}

function Row(props: { title: string; note?: string; onPress: () => void }) {
  return (
    <Pressable style={styles.row} onPress={props.onPress}>
      <View style={styles.flex1}>
        <Text style={styles.title}>{props.title}</Text>
        {props.note ? <Text style={styles.note}>{props.note}</Text> : null}
      </View>
      <Text style={styles.arrow}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
  content: { paddingBottom: 40, maxWidth: 720, width: '100%', alignSelf: 'center' },
  section: { color: colors.muted, fontWeight: '800', fontSize: 13, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 13,
    backgroundColor: colors.panel,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  title: { color: colors.text, fontSize: 16 },
  note: { color: colors.muted, fontSize: 12, marginTop: 2 },
  arrow: { color: colors.muted, fontSize: 22 },
  danger: { color: colors.danger, fontWeight: '700' },
  chip: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  chipTextOn: { color: colors.onAccent },
  footer: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: 24 },
});
