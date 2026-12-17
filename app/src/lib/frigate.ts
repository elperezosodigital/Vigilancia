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
};

export type Group = {
  name: string;
  cameras: string[];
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
  camera_groups?: Record<string, { cameras?: string[] | string; order?: number }>;
  go2rtc?: { streams?: Record<string, unknown> };
};

export async function loadSetup(session: Session): Promise<FrigateSetup> {
  const res = await fetch(`${session.server}/api/config`, {
    credentials: 'include',
    headers: authHeaders(session),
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
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));

  const known = new Set(cameras.map((c) => c.name));
  const groups: Group[] = Object.entries(config.camera_groups ?? {})
    .sort(([, a], [, b]) => (a.order ?? 0) - (b.order ?? 0))
    .map(([name, g]) => {
      const list = typeof g.cameras === 'string' ? g.cameras.split(',') : g.cameras ?? [];
      return { name, cameras: list.map((c) => c.trim()).filter((c) => known.has(c)) };
    })
    .filter((g) => g.cameras.length > 0);

  return { cameras, groups };
}

export function snapshotUrl(session: Session, camera: string, height: number, stamp: number): string {
  return `${session.server}/api/${encodeURIComponent(camera)}/latest.jpg?h=${height}&t=${stamp}`;
}
