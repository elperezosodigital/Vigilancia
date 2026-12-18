// Cliente mínimo de la API de Frigate 0.18 (puerto 8971, con usuario y clave).
// Frigate devuelve el token de sesión en la cookie "frigate_token". La guardamos
// también nosotros para mandarla como "Authorization: Bearer" en cada pedido.

export type Session = {
  server: string; // ej. https://server.tu-red.ts.net
  user: string;
  password: string;
  token: string | null;
};

export type Camera = {
  name: string;
  label: string;
  liveStream: string; // nombre del stream de go2rtc para el video en vivo
  liveOnly: boolean; // cámara apagada en Frigate (ej. solar): solo video en vivo al tocarla
  customName: string; // nombre puesto por Hernán (friendly_name); vacío si no tiene
};

export type Group = {
  name: string;
  cameras: string[];
  icon?: string;
};

export type FrigateSetup = {
  cameras: Camera[];
  groups: Group[];
};

export class AuthError extends Error {}

export function normalizeServer(raw: string): string {
  let s = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  return s;
}

function tokenFromSetCookie(header: string | null): string | null {
  if (!header) return null;
  const match = header.match(/frigate_token=([^;,\s]+)/);
  return match ? match[1] : null;
}

export async function login(server: string, user: string, password: string): Promise<string | null> {
  const res = await fetch(`${server}/api/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': '1' },
    body: JSON.stringify({ user, password }),
  });
  if (res.status === 401 || res.status === 400) throw new AuthError('Usuario o clave incorrectos');
  if (!res.ok) throw new Error(`El server respondió ${res.status}`);
  // En Android se puede leer la cookie; en iPhone queda guardada por el sistema
  // y se manda sola, así que el token puede venir vacío sin que sea un error.
  return tokenFromSetCookie(res.headers.get('set-cookie'));
}

export function authHeaders(session: Session): Record<string, string> {
  return session.token ? { Authorization: `Bearer ${session.token}` } : {};
}

function prettyName(name: string): string {
  return name.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

type RawConfig = {
  cameras?: Record<
    string,
    { enabled?: boolean; friendly_name?: string | null; live?: { streams?: Record<string, string> } }
  >;
  camera_groups?: Record<string, { cameras?: string[] | string; order?: number; icon?: string }>;
  go2rtc?: { streams?: Record<string, unknown> };
};

export async function loadSetup(session: Session): Promise<FrigateSetup> {
  const res = await fetch(`${session.server}/api/config`, {
    credentials: 'include',
    // Frigate guarda las respuestas 5 segundos; así se ven al instante los cambios de Editar.
    headers: { ...authHeaders(session), 'X-Cache-Bypass': '1' },
  });
  if (res.status === 401 || res.status === 403) throw new AuthError('La sesión venció');
  if (!res.ok) throw new Error(`El server respondió ${res.status}`);
  const config = (await res.json()) as RawConfig;

  const streamNames = new Set(Object.keys(config.go2rtc?.streams ?? {}));
  const cameras: Camera[] = Object.entries(config.cameras ?? {})
    // Las apagadas solo se muestran si tienen stream en go2rtc para verlas en vivo.
    .filter(([name, c]) => c.enabled !== false || streamNames.has(name))
    .map(([name, c]) => {
      const streams = Object.values(c.live?.streams ?? {});
      return {
        name,
        label: c.friendly_name || prettyName(name),
        // La primera es la de alta calidad; si no hay, go2rtc usa el nombre de la cámara.
        liveStream: streams[0] ?? name,
        liveOnly: c.enabled === false,
        customName: c.friendly_name ?? '',
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));

  const known = new Set(cameras.map((c) => c.name));
  const groups: Group[] = Object.entries(config.camera_groups ?? {})
    .sort(([, a], [, b]) => (a.order ?? 0) - (b.order ?? 0))
    .map(([name, g]) => {
      const list = typeof g.cameras === 'string' ? g.cameras.split(',') : g.cameras ?? [];
      return { name, icon: g.icon, cameras: list.map((c) => c.trim()).filter((c) => known.has(c)) };
    })
    .filter((g) => g.cameras.length > 0);

  return { cameras, groups };
}

export class PermissionError extends Error {}

// Guarda en el config.yml del server los nombres de las cámaras y los grupos.
// Frigate lo aplica al instante (sin reiniciar) y lo ven todos los teléfonos.
// Solo un usuario "admin" de Frigate puede hacerlo.
export async function saveLayout(
  session: Session,
  cameras: Camera[],
  names: Record<string, string>,
  groups: Group[],
  originalGroups: string[],
): Promise<void> {
  const camerasData: Record<string, { friendly_name: string | null }> = {};
  for (const cam of cameras) {
    const next = (names[cam.name] ?? cam.customName).trim();
    if (next === cam.customName) continue;
    // null borra el nombre; solo se manda si había uno (borrar algo que no está da error).
    if (next === '' && cam.customName === '') continue;
    camerasData[cam.name] = { friendly_name: next === '' ? null : next };
  }
  const groupsData: Record<string, { cameras: string[]; icon: string; order: number } | null> = {};
  // Un grupo borrado o renombrado se manda en null: Frigate lo saca del config.yml.
  const kept = new Set(groups.map((g) => g.name.trim()));
  for (const old of originalGroups) if (!kept.has(old)) groupsData[old] = null;
  groups.forEach((g, i) => {
    groupsData[g.name.trim()] = { cameras: g.cameras, icon: g.icon ?? 'generic', order: i + 1 };
  });

  const configData: Record<string, unknown> = { camera_groups: groupsData };
  if (Object.keys(camerasData).length) configData.cameras = camerasData;

  const res = await fetch(`${session.server}/api/config/set`, {
    method: 'PUT',
    credentials: 'include',
    headers: { ...authHeaders(session), 'Content-Type': 'application/json', 'X-CSRF-TOKEN': '1' },
    body: JSON.stringify({ requires_restart: 0, config_data: configData }),
  });
  if (res.status === 401) throw new AuthError('La sesión venció');
  if (res.status === 403) throw new PermissionError('Solo el usuario admin puede cambiar nombres y grupos.');
  let message = `El server respondió ${res.status}`;
  try {
    const json = (await res.json()) as { success?: boolean; message?: string };
    if (res.ok && json.success !== false) return;
    if (json.message) message = json.message;
  } catch {
    if (res.ok) return;
  }
  throw new Error(message);
}

// Reglas para el nombre de un grupo: Frigate usa los puntos para separar partes del
// config, y un nombre que es solo un número lo toma como posición de una lista.
export function groupNameProblem(name: string, others: string[]): string | null {
  const n = name.trim();
  if (n.length < 2) return 'El nombre del grupo necesita al menos 2 letras.';
  if (n.includes('.')) return 'El nombre del grupo no puede llevar puntos.';
  if (/^\d+$/.test(n)) return 'El nombre del grupo no puede ser solo un número.';
  if (n.toLowerCase() === 'todas') return '"Todas" ya es la pestaña con todas las cámaras.';
  if (others.some((o) => o.trim().toLowerCase() === n.toLowerCase())) return `Ya hay un grupo "${n}".`;
  return null;
}

export function snapshotUrl(session: Session, camera: string, height: number, stamp: number): string {
  return `${session.server}/api/${encodeURIComponent(camera)}/latest.jpg?h=${height}&t=${stamp}`;
}
