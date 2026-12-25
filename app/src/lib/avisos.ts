import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { api, login, type Session } from './frigate';
import { getPref, setPref } from './prefs';

// Avisos al teléfono: los manda el programa "avisos" del server (docker-compose),
// que mira las alertas de Frigate y las pasa por Expo a Apple y Google.

export type AvisosPrefs = {
  enabled: boolean;
  severity: 'alert' | 'all';
  cameras: string[];
  labels: string[];
  muteUntil: number;
  quiet: { on: boolean; from: string; to: string };
  mode: 'casa' | 'fuera';
  cooldown: number;
  summary: boolean;
};

export type DaySummary = { total: number; lines: { label: string; camera: string; count: number }[] };

// Cómo se muestran los avisos con la app abierta.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export class PushSetupError extends Error {}

async function androidChannels() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('alertas', {
    name: 'Alertas de cámaras',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
    lightColor: '#5EE08A',
  });
  await Notifications.setNotificationChannelAsync('resumen', {
    name: 'Resumen del día',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

// Pide permiso, saca el token del teléfono y lo registra en el server.
export async function registerPush(session: Session): Promise<{ token: string; prefs: AvisosPrefs }> {
  if (!Device.isDevice) throw new PushSetupError('Los avisos solo andan en un teléfono de verdad, no en el simulador.');
  await androidChannels();
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') throw new PushSetupError('Falta el permiso de avisos. Activalo en Ajustes > Vigilancia > Notificaciones.');
  const projectId =
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
    Constants.easConfig?.projectId;
  if (!projectId) throw new PushSetupError('Esta versión de la app se compiló sin "eas init". Ver README, "Avisos al teléfono".');
  let token: string;
  try {
    token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch (e) {
    throw new PushSetupError(
      Platform.OS === 'android'
        ? 'Falta configurar Firebase en la app de Android (README, "Avisos al teléfono").'
        : `No se pudo obtener el permiso de Apple: ${(e as Error).message}`,
    );
  }
  const r = await api<{ prefs: AvisosPrefs }>(session, '/avisos/registro', {
    method: 'POST',
    body: { token, platform: Platform.OS, base: session.server },
  });
  await setPref('pushToken', token);
  return { token, prefs: r.prefs };
}

export const savedPushToken = () => getPref<string | null>('pushToken', null);

export async function loadAvisosPrefs(session: Session, token: string): Promise<AvisosPrefs> {
  return (await api<{ prefs: AvisosPrefs }>(session, `/avisos/ajustes?token=${encodeURIComponent(token)}`, { fresh: true })).prefs;
}

export async function saveAvisosPrefs(session: Session, token: string, prefs: Partial<AvisosPrefs>): Promise<AvisosPrefs> {
  return (await api<{ prefs: AvisosPrefs }>(session, '/avisos/ajustes', { method: 'PUT', body: { token, prefs } })).prefs;
}

export async function testPush(session: Session, token: string) {
  await api(session, '/avisos/prueba', { method: 'POST', body: { token } });
}

export async function unregisterPush(session: Session, token: string) {
  await api(session, `/avisos/registro?token=${encodeURIComponent(token)}`, { method: 'DELETE' });
  await setPref('pushToken', null);
}

export async function daySummary(session: Session): Promise<DaySummary> {
  return api<DaySummary>(session, '/avisos/resumen', { fresh: true });
}

// --- Botón Avisos: enciende o apaga la detección en el server, para todos los teléfonos ---

export async function detectionOn(session: Session): Promise<boolean> {
  return (await api<{ on: boolean }>(session, '/avisos/deteccion', { fresh: true })).on;
}

export async function setDetection(session: Session, on: boolean): Promise<boolean> {
  return (await api<{ on: boolean }>(session, '/avisos/deteccion', { method: 'POST', body: { on }, timeoutMs: 30000 })).on;
}

// --- Silencio automático al llegar a casa (punto 17) ---
// El teléfono avisa al server cuando entra o sale del círculo de la casa.

export const HOME_TASK = 'vigilancia-casa';
export type Home = { latitude: number; longitude: number; radius: number };

async function sessionFromStore(): Promise<Session | null> {
  try {
    const raw = await SecureStore.getItemAsync('vigilancia.session');
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

async function setModeInBackground(mode: 'casa' | 'fuera') {
  const session = await sessionFromStore();
  const token = await savedPushToken();
  if (!session || !token) return;
  try {
    await saveAvisosPrefs(session, token, { mode });
  } catch {
    // La sesión pudo vencer: se entra de nuevo con la clave guardada y se reintenta una vez.
    try {
      const fresh = await login(session.server, session.user, session.password);
      const next = { ...session, token: fresh ?? session.token };
      await SecureStore.setItemAsync('vigilancia.session', JSON.stringify(next));
      await saveAvisosPrefs(next, token, { mode });
    } catch {
      // sin conexión: se corrige la próxima vez que cruce el límite o que se abra la app
    }
  }
}

if (!TaskManager.isTaskDefined(HOME_TASK)) {
  TaskManager.defineTask<{ eventType: Location.GeofencingEventType }>(HOME_TASK, async ({ data, error }) => {
    if (error || !data) return;
    await setModeInBackground(data.eventType === Location.GeofencingEventType.Enter ? 'casa' : 'fuera');
  });
}

export const savedHome = () => getPref<Home | null>('home', null);

export async function setHomeHere(radius = 150): Promise<Home> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') throw new PushSetupError('Falta el permiso de ubicación.');
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted')
    throw new PushSetupError('Para saber cuándo llegás hace falta la ubicación "Siempre". Cambiala en Ajustes > Vigilancia > Ubicación.');
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  const home = { latitude: pos.coords.latitude, longitude: pos.coords.longitude, radius };
  await setPref('home', home);
  await Location.startGeofencingAsync(HOME_TASK, [{ identifier: 'casa', ...home, notifyOnEnter: true, notifyOnExit: true }]);
  return home;
}

export async function clearHome() {
  await setPref('home', null);
  if (await Location.hasStartedGeofencingAsync(HOME_TASK).catch(() => false)) await Location.stopGeofencingAsync(HOME_TASK);
}
