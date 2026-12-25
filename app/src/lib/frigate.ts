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
  streams: { label: string; stream: string }[]; // calidades disponibles (ej. Alta y Baja)
  liveOnly: boolean; // cámara apagada en Frigate (de otra casa o solar): solo video en vivo, sin grabar
  customName: string; // nombre puesto por Hernán (friendly_name); vacío si no tiene
};

export type Group = {
  name: string;
  cameras: string[];
  icon?: string;
};

export type Profile = {
  username: string;
  role: string; // admin, viewer o un rol por locación (loc_...)
  allowedCameras: string[];
};

export type FrigateSetup = {
  cameras: Camera[];
  groups: Group[];
  profile: Profile;
  isAdmin: boolean;
  roles: Record<string, string[]>; // roles por locación que existen en el server
};

export class AuthError extends Error {}

export function normalizeServer(raw: string): string {
  let s = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  return s;
}

// El server publica Vigilancia en el puerto 8443 de su dirección de Tailscale, porque la
// dirección sola la puede estar usando otro programa. Así alcanza con escribir (o tener
// guardada) la dirección sin puerto. Se reconoce porque contesta nuestro programa de avisos.
export async function findServer(server: string): Promise<string> {
  if (!/^https:\/\/[^/:]+$/i.test(server)) return server;
  const candidate = `${server}:8443`;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 5000);
  try {
    const res = await fetch(`${candidate}/avisos/salud`, { signal: stop.signal });
    const body = (await res.json()) as { ok?: unknown };
    return typeof body.ok === 'boolean' ? candidate : server;
  } catch {
    return server;
  } finally {
    clearTimeout(timer);
  }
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
  auth?: { roles?: Record<string, string[]> };
};

export async function loadSetup(session: Session): Promise<FrigateSetup> {
  const [config, rawProfile] = await Promise.all([
    api<RawConfig>(session, '/api/config', { fresh: true }),
    api<{ username?: string; role?: string; allowed_cameras?: string[] }>(session, '/api/profile', { fresh: true }),
  ]);
  const profile: Profile = {
    username: rawProfile.username ?? session.user,
    role: rawProfile.role ?? 'viewer',
    allowedCameras: rawProfile.allowed_cameras ?? Object.keys(config.cameras ?? {}),
  };
  const allowed = new Set(profile.allowedCameras);

  const streamNames = new Set(Object.keys(config.go2rtc?.streams ?? {}));
  const cameras: Camera[] = Object.entries(config.cameras ?? {})
    // Las apagadas solo se muestran si tienen stream en go2rtc para verlas en vivo.
    .filter(([name, c]) => allowed.has(name) && (c.enabled !== false || streamNames.has(name)))
    .map(([name, c]) => {
      const streams = Object.values(c.live?.streams ?? {});
      return {
        name,
        label: c.friendly_name || prettyName(name),
        // La primera es la de alta calidad; si no hay, go2rtc usa el nombre de la cámara.
        liveStream: streams[0] ?? name,
        streams: Object.entries(c.live?.streams ?? {}).map(([label, stream]) => ({ label, stream })),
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

  const roles = Object.fromEntries(
    Object.entries(config.auth?.roles ?? {}).filter(([r]) => r.startsWith(ROLE_PREFIX)),
  );
  return { cameras, groups, profile, isAdmin: profile.role === 'admin', roles };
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
  roles: Record<string, string[]> = {},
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
  // Los usuarios de una locación ven las cámaras de su grupo: si el grupo cambia, su rol también.
  const rolesData: Record<string, string[]> = {};
  for (const g of groups) {
    const role = roleForGroup(g.name);
    if (roles[role] && g.cameras.length) rolesData[role] = g.cameras;
  }
  if (Object.keys(rolesData).length) configData.auth = { roles: rolesData };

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

// ---------------------------------------------------------------------------
// Pedidos genéricos a la API de Frigate 0.18 (rutas leídas del código de la versión).
// ---------------------------------------------------------------------------

type ApiOptions = { method?: string; body?: unknown; fresh?: boolean; timeoutMs?: number };

export async function api<T>(session: Session, path: string, opts: ApiOptions = {}): Promise<T> {
  const headers: Record<string, string> = { ...authHeaders(session) };
  // Frigate guarda las respuestas 5 segundos; "fresh" pide la versión al día.
  if (opts.fresh) headers['X-Cache-Bypass'] = '1';
  if (opts.method && opts.method !== 'GET') headers['X-CSRF-TOKEN'] = '1';
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15000);
  let res: Response;
  try {
    res = await fetch(`${session.server}${path}`, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401) throw new AuthError('La sesión venció');
  if (res.status === 403) throw new PermissionError('Este usuario no tiene permiso para esto.');
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const msg = (json as { message?: string } | null)?.message;
    throw new Error(msg || `El server respondió ${res.status}`);
  }
  return json as T;
}

// Sirve para el aviso de conexión: responde rápido si el server está al alcance.
export async function ping(session: Session): Promise<boolean> {
  try {
    const res = await fetch(`${session.server}/api/version`, { headers: authHeaders(session), credentials: 'include' });
    return res.status < 500;
  } catch {
    return false;
  }
}

// --- Revisión de eventos (alertas y detecciones) ---

export type Severity = 'alert' | 'detection';

export type ReviewItem = {
  id: string;
  camera: string;
  start_time: number;
  end_time: number | null;
  severity: Severity;
  thumb_path: string;
  has_been_reviewed: boolean;
  data: { objects?: string[]; audio?: string[]; zones?: string[]; detections?: string[] };
};

export type ReviewQuery = {
  severity?: Severity;
  reviewed?: 0 | 1;
  cameras?: string[];
  labels?: string[];
  after?: number;
  before?: number;
  limit?: number;
};

export async function fetchReviews(session: Session, q: ReviewQuery): Promise<ReviewItem[]> {
  const params = new URLSearchParams();
  if (q.severity) params.set('severity', q.severity);
  if (q.reviewed !== undefined) params.set('reviewed', String(q.reviewed));
  if (q.cameras?.length) params.set('cameras', q.cameras.join(','));
  if (q.labels?.length) params.set('labels', q.labels.join(','));
  if (q.after) params.set('after', String(Math.floor(q.after)));
  if (q.before) params.set('before', String(Math.ceil(q.before)));
  params.set('limit', String(q.limit ?? 200));
  const items = await api<ReviewItem[]>(session, `/api/review?${params.toString()}`, { fresh: true });
  return items ?? [];
}

export async function markReviewed(session: Session, ids: string[], reviewed = true): Promise<void> {
  if (!ids.length) return;
  // Frigate acepta lotes; se mandan de a 100 para no armar pedidos enormes.
  for (let i = 0; i < ids.length; i += 100) {
    await api(session, '/api/reviews/viewed', { method: 'POST', body: { ids: ids.slice(i, i + 100), reviewed } });
  }
}

export function reviewThumbUrl(session: Session, item: ReviewItem): string {
  return `${session.server}/${item.thumb_path.replace(/^\/media\/frigate\//, '')}`;
}

export function reviewClipUrl(session: Session, id: string): string {
  return `${session.server}/api/review/${encodeURIComponent(id)}/clip.mp4`;
}

export function rangeClipUrl(session: Session, camera: string, start: number, end: number): string {
  return `${session.server}/api/${encodeURIComponent(camera)}/start/${Math.floor(start)}/end/${Math.ceil(end)}/clip.mp4`;
}

export function frameUrl(session: Session, camera: string, time: number): string {
  return `${session.server}/api/${encodeURIComponent(camera)}/recordings/${time.toFixed(2)}/snapshot.jpg`;
}

export function vodUrl(session: Session, camera: string, start: number, end: number): string {
  return `${session.server}/vod/${encodeURIComponent(camera)}/start/${Math.floor(start)}/end/${Math.ceil(end)}/master.m3u8`;
}

const LABELS: Record<string, string> = {
  person: 'Persona',
  car: 'Auto',
  truck: 'Camión',
  motorcycle: 'Moto',
  bicycle: 'Bici',
  dog: 'Perro',
  cat: 'Gato',
};

export function labelName(label: string): string {
  return LABELS[label] ?? label;
}

// --- Estado del server ---

export type Stats = {
  cameras?: Record<string, { camera_fps?: number; detection_fps?: number; process_fps?: number }>;
  cpu_usages?: Record<string, { cpu?: string; mem?: string }>;
  detectors?: Record<string, { inference_speed?: number }>;
  service?: {
    uptime?: number;
    version?: string;
    storage?: Record<string, { total?: number; used?: number; free?: number }>;
  };
};

export function fetchStats(session: Session): Promise<Stats> {
  return api<Stats>(session, '/api/stats', { fresh: true });
}

// Uso del procesador medido desde Windows (medir-cpu.ps1), en % del server completo.
export type CpuReport = {
  at: number;
  cores: number;
  cpu: number;
  mem: number;
  docker: number;
  dockerOk: boolean;
  stale: boolean;
  containers: { name: string; cpu: number; mem: string }[];
  programs: { name: string; cpu: number }[];
  history: { t: number; avg: number | null; max: number | null }[];
};

export function fetchCpu(session: Session): Promise<CpuReport> {
  return api<CpuReport>(session, '/avisos/cpu', { fresh: true });
}

// --- Usuarios (solo admin) ---

export type FrigateUser = { username: string; role: string };
export const ROLE_PREFIX = 'loc_';

// Nombre del rol de Frigate para una locación: solo letras, números y guion bajo.
export function roleForGroup(group: string): string {
  const slug = group
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${ROLE_PREFIX}${slug || 'grupo'}`;
}

export function listUsers(session: Session): Promise<FrigateUser[]> {
  return api<FrigateUser[]>(session, '/api/users', { fresh: true });
}

export async function createUser(
  session: Session,
  username: string,
  password: string,
  access: { kind: 'all' } | { kind: 'group'; group: Group },
): Promise<void> {
  let role = 'viewer';
  if (access.kind === 'group') {
    role = roleForGroup(access.group.name);
    // El rol tiene que existir en el config antes de crear el usuario.
    await api(session, '/api/config/set', {
      method: 'PUT',
      body: { requires_restart: 0, config_data: { auth: { roles: { [role]: access.group.cameras } } } },
    });
  }
  await api(session, '/api/users', { method: 'POST', body: { username, password, role } });
}

export async function deleteUser(session: Session, username: string): Promise<void> {
  await api(session, `/api/users/${encodeURIComponent(username)}`, { method: 'DELETE' });
}

// --- Grabaciones de una cámara ---

export type RecordingSegment = { start_time: number; end_time: number; motion?: number; objects?: number };

export async function fetchRecordings(
  session: Session,
  camera: string,
  after: number,
  before: number,
): Promise<RecordingSegment[]> {
  const q = `after=${Math.floor(after)}&before=${Math.ceil(before)}`;
  return (await api<RecordingSegment[]>(session, `/api/${encodeURIComponent(camera)}/recordings?${q}`, { fresh: true })) ?? [];
}

// El video de una hora junta solo los pedazos grabados, así que el segundo N del
// video no siempre es "inicio + N". Estas funciones pasan de uno a otro.
export function makeTimeMap(segments: RecordingSegment[], start: number, end: number) {
  const parts = segments
    .map((s) => ({ a: Math.max(s.start_time, start), b: Math.min(s.end_time, end) }))
    .filter((p) => p.b > p.a);
  return {
    parts,
    toAbsolute(t: number): number {
      let acc = 0;
      for (const p of parts) {
        const len = p.b - p.a;
        if (t <= acc + len) return p.a + (t - acc);
        acc += len;
      }
      return parts.length ? parts[parts.length - 1].b : start + t;
    },
    toPlayer(abs: number): number {
      let acc = 0;
      for (const p of parts) {
        if (abs < p.a) return acc;
        if (abs <= p.b) return acc + (abs - p.a);
        acc += p.b - p.a;
      }
      return acc;
    },
  };
}
