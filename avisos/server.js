// Avisos de Vigilancia: mira las alertas de Frigate y las manda a los teléfonos
// por el servicio de avisos de Expo (que las pasa a Apple y a Google).
// Sin dependencias: solo Node 22. Guarda todo en /data/avisos.json.
'use strict';

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const net = require('node:net');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 5010);
const FRIGATE_API = process.env.FRIGATE_API || 'http://frigate:5000/api'; // interno, sin clave
const FRIGATE_AUTH = process.env.FRIGATE_AUTH || 'https://frigate:8971/api'; // para validar usuarios
const EXPO_PUSH = process.env.EXPO_PUSH_URL || 'https://exp.host/--/api/v2/push/send';
const EXPO_TOKEN = process.env.EXPO_ACCESS_TOKEN || '';
const POLL_MS = Number(process.env.AVISOS_POLL_MS || 5000);
const SUMMARY_HOUR = Number(process.env.AVISOS_RESUMEN_HORA || 20);
const DATA = process.env.AVISOS_DATA || '/data/avisos.json';
const CPU_DIR = process.env.CPU_DIR || '/data'; // lo escribe medir-cpu.ps1 desde Windows
const DRY = process.env.AVISOS_PRUEBA === '1'; // en la prueba de GitHub no manda nada afuera

const LABELS = { person: 'Persona', car: 'Auto', motorcycle: 'Moto', bicycle: 'Bici', truck: 'Camión', bus: 'Bus', dog: 'Perro', cat: 'Gato', package: 'Paquete' };
const labelName = (l) => LABELS[l] || l;

// ---------- datos ----------
let db = { devices: {}, seen: {}, lastSummaryDay: '', sent: [] };
try {
  db = { ...db, ...JSON.parse(fs.readFileSync(DATA, 'utf8')) };
} catch {}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(require('node:path').dirname(DATA), { recursive: true });
    fs.writeFileSync(DATA + '.tmp', JSON.stringify(db));
    fs.renameSync(DATA + '.tmp', DATA);
  }, 200);
}

const DEFAULT_PREFS = {
  enabled: true,
  severity: 'alert', // 'alert' o 'all' (también detecciones)
  cameras: [], // vacío = todas las que el usuario puede ver
  labels: [], // vacío = todas
  muteUntil: 0, // segundos
  quiet: { on: false, from: '23:00', to: '06:00' },
  mode: 'fuera', // 'casa' silencia todo
  cooldown: 60, // segundos entre avisos de la misma cámara
  summary: true,
};

// ---------- ayuda http ----------
function getJson(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(
      u,
      { method: 'GET', headers, rejectUnauthorized: false, timeout: 10000 },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          if (res.statusCode >= 400) return reject(Object.assign(new Error('HTTP ' + res.statusCode), { status: res.statusCode }));
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

function pipeFrom(url, res) {
  http
    .get(url, (r) => {
      if (r.statusCode >= 400) {
        res.writeHead(404).end();
        r.resume();
        return;
      }
      res.writeHead(200, { 'Content-Type': r.headers['content-type'] || 'image/webp', 'Cache-Control': 'private, max-age=86400' });
      r.pipe(res);
    })
    .on('error', () => res.writeHead(502).end());
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 64 * 1024) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
  });
}

const send = (res, status, obj) => {
  if (obj && obj.error && !obj.message) obj.message = obj.error;
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
};

// El usuario se valida con el mismo token de Frigate que usa la app.
// En iPhone la sesión puede ir en la cookie frigate_token en vez del encabezado.
async function profileOf(req) {
  const auth = req.headers.authorization || '';
  const cookie = (req.headers.cookie || '').match(/(?:^|;\s*)frigate_token=([^;\s]+)/);
  const headers = /^Bearer \S+$/.test(auth) ? { Authorization: auth } : cookie ? { Cookie: `frigate_token=${cookie[1]}` } : null;
  if (!headers) return null;
  try {
    const p = await getJson(FRIGATE_AUTH + '/profile', headers);
    if (!p || !p.username) return null;
    return { username: p.username, role: p.role, allowed: p.allowed_cameras || null };
  } catch {
    return null;
  }
}

// ---------- reglas ----------
const minutesOf = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
function inQuiet(q, now = new Date()) {
  if (!q || !q.on) return false;
  const t = now.getHours() * 60 + now.getMinutes();
  const a = minutesOf(q.from);
  const b = minutesOf(q.to);
  return a <= b ? t >= a && t < b : t >= a || t < b;
}

function wants(device, review, nowSec) {
  const p = { ...DEFAULT_PREFS, ...device.prefs };
  if (!p.enabled) return false;
  if (p.mode === 'casa') return false;
  if (p.muteUntil && nowSec < p.muteUntil) return false;
  if (inQuiet(p.quiet)) return false;
  if (p.severity !== 'all' && review.severity !== 'alert') return false;
  if (device.allowed && !device.allowed.includes(review.camera)) return false;
  if (p.cameras.length && !p.cameras.includes(review.camera)) return false;
  const objs = review.data?.objects || [];
  if (p.labels.length && !objs.some((o) => p.labels.includes(o))) return false;
  const last = device.lastByCamera?.[review.camera] || 0;
  if (nowSec - last < (p.cooldown || 0)) return false;
  return true;
}

// ---------- envío ----------
async function push(messages) {
  if (!messages.length) return;
  db.sent.push(...messages.map((m) => ({ at: Date.now(), to: m.to.slice(0, 24), title: m.title, data: m.data })));
  db.sent = db.sent.slice(-50);
  save();
  if (DRY) return;
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    try {
      const r = await fetch(EXPO_PUSH, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(EXPO_TOKEN ? { Authorization: 'Bearer ' + EXPO_TOKEN } : {}),
        },
        body: JSON.stringify(chunk),
      });
      const j = await r.json().catch(() => ({}));
      (j.data || []).forEach((ticket, k) => {
        if (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
          delete db.devices[chunk[k].to];
          save();
        } else if (ticket.status === 'error') {
          console.log('aviso rechazado:', ticket.message);
        }
      });
    } catch (e) {
      console.log('no se pudo mandar avisos:', e.message);
    }
  }
}

function cameraLabel(name) {
  return cameraNames[name] || name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}
let cameraNames = {};
let recordsAlone = false; // si Frigate no graba solo, un aviso no tiene clip: abre la cámara en vivo
async function loadNames() {
  try {
    const c = await getJson(FRIGATE_API + '/config');
    recordsAlone = !!c.record?.enabled;
    cameraNames = Object.fromEntries(Object.entries(c.cameras || {}).map(([k, v]) => [k, v.friendly_name || k]));
  } catch {}
}

function messageFor(device, review) {
  const objs = review.data?.objects || [];
  const what = objs.length ? objs.map(labelName).join(', ') : 'Movimiento';
  const msg = {
    to: device.token,
    title: `${what} en ${cameraLabel(review.camera)}`,
    body: recordsAlone ? 'Tocá para ver el clip' : 'Tocá para ver en vivo',
    sound: 'default',
    priority: 'high',
    channelId: 'alertas',
    data: { reviewId: review.id, camera: review.camera, t: review.start_time, live: !recordsAlone },
  };
  if (device.base && device.key) {
    msg.richContent = { image: `${device.base}/avisos/foto/${encodeURIComponent(review.id)}?k=${device.key}` };
    msg.mutableContent = true;
  }
  return msg;
}

// ---------- bucle de alertas ----------
let lastPoll = Date.now() / 1000 - 120;
let lastOk = 0;
let lastError = '';
async function poll() {
  const nowSec = Date.now() / 1000;
  try {
    const reviews = await getJson(`${FRIGATE_API}/review?after=${Math.floor(lastPoll - 60)}&limit=100`);
    lastOk = Date.now();
    lastError = '';
    lastPoll = nowSec;
    const fresh = (Array.isArray(reviews) ? reviews : []).filter((r) => r && r.id && !db.seen[r.id]).sort((a, b) => a.start_time - b.start_time);
    if (!fresh.length) return;
    const messages = [];
    for (const r of fresh) {
      db.seen[r.id] = Math.floor(nowSec);
      for (const d of Object.values(db.devices)) {
        if (wants(d, r, nowSec)) {
          messages.push(messageFor(d, r));
          d.lastByCamera = { ...(d.lastByCamera || {}), [r.camera]: nowSec };
        }
      }
    }
    // Se olvida lo visto hace más de 2 días.
    for (const [id, t] of Object.entries(db.seen)) if (nowSec - t > 172800) delete db.seen[id];
    save();
    await push(messages);
  } catch (e) {
    lastError = e.message;
  }
}

// ---------- resumen del día ----------
async function summaryFor(allowed, startSec, endSec) {
  const reviews = await getJson(`${FRIGATE_API}/review?after=${Math.floor(startSec)}&before=${Math.floor(endSec)}&limit=1000&severity=alert`);
  const counts = {};
  for (const r of reviews) {
    if (allowed && !allowed.includes(r.camera)) continue;
    for (const o of r.data?.objects || []) {
      const k = `${o}|${r.camera}`;
      counts[k] = (counts[k] || 0) + 1;
    }
  }
  const lines = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => {
      const [o, cam] = k.split('|');
      return { label: labelName(o), camera: cameraLabel(cam), count: n };
    });
  return { total: reviews.filter((r) => !allowed || allowed.includes(r.camera)).length, lines };
}
const summaryText = (s) =>
  s.total === 0
    ? 'Hoy no hubo alertas.'
    : s.lines
        .slice(0, 4)
        .map((l) => `${l.count} ${l.label.toLowerCase()} en ${l.camera}`)
        .join(', ') + (s.lines.length > 4 ? '…' : '.');

async function maybeDailySummary() {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  if (now.getHours() !== SUMMARY_HOUR || db.lastSummaryDay === day) return;
  db.lastSummaryDay = day;
  save();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const messages = [];
  for (const d of Object.values(db.devices)) {
    const p = { ...DEFAULT_PREFS, ...d.prefs };
    if (!p.enabled || !p.summary) continue;
    try {
      const s = await summaryFor(d.allowed, start.getTime() / 1000, now.getTime() / 1000);
      messages.push({ to: d.token, title: 'Resumen de hoy', body: summaryText(s), sound: 'default', channelId: 'resumen', data: { summary: true } });
    } catch {}
  }
  await push(messages);
}

// ---------- procesador ----------
// Última medida y la historia de 24 horas, resumida en tramos de media hora.
const CPU_SLOT = 1800;
function cpuReport(nowSec = Date.now() / 1000) {
  const path = require('node:path');
  let last;
  try {
    last = JSON.parse(fs.readFileSync(path.join(CPU_DIR, 'cpu.json'), 'utf8'));
  } catch {
    return null;
  }
  const slots = Array.from({ length: 48 }, () => ({ sum: 0, n: 0, max: 0 }));
  const first = (Math.floor(nowSec / CPU_SLOT) - 47) * CPU_SLOT;
  let csv = '';
  try {
    csv = fs.readFileSync(path.join(CPU_DIR, 'cpu-historial.csv'), 'utf8');
  } catch {}
  for (const line of csv.split(/\r?\n/)) {
    const [t, cpu] = line.split(',').map(Number);
    const s = slots[Math.floor((t - first) / CPU_SLOT)];
    if (!line || !s || !Number.isFinite(cpu)) continue;
    s.sum += cpu;
    s.n += 1;
    s.max = Math.max(s.max, cpu);
  }
  const history = slots.map((s, i) => ({ t: first + i * CPU_SLOT, avg: s.n ? Math.round(s.sum / s.n) : null, max: s.n ? Math.round(s.max) : null }));
  return { ...last, stale: nowSec - last.at > 300, history };
}

// ---------- botón Avisos (encender y apagar la detección) ----------
// Apagado, Frigate suelta las cámaras y no gasta procesador en buscar personas.
// Solo toca las que están encendidas en config.yml; las demás son solo en vivo.
db.detect ??= false;
async function detectState() {
  const c = await getJson(FRIGATE_API + '/config', { 'X-Cache-Bypass': '1' });
  return Object.entries(c.cameras || {})
    .filter(([, v]) => v.enabled_in_config)
    .map(([name, v]) => ({ name, on: !!v.enabled }));
}
async function applyDetect() {
  const cams = await detectState();
  for (const cam of cams.filter((x) => x.on !== db.detect)) {
    const r = await fetch(`${FRIGATE_API}/camera/${cam.name}/set/enabled`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': '1' },
      body: JSON.stringify({ value: db.detect ? 'ON' : 'OFF' }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`Frigate respondió ${r.status}`);
  }
  return cams.map((x) => x.name);
}

// ---------- grabar a mano ----------
// El botón Grabar de la app. Graba el puente de Wyze (copia el video, casi sin gastar
// procesador) en la carpeta grabaciones/ del server. Se corta solo a los 30 minutos
// por si queda olvidado.
const BRIDGE_API = process.env.BRIDGE_API || 'http://wyze-bridge:5080/api';
const REC_DIR = process.env.GRABACIONES_DIR || '/grabaciones';
const REC_MAX_SEC = 30 * 60;
const REC_MIN_FREE = 10e9;
const CAMERA = /^[a-z0-9_-]+$/;
const CLIP = /^([a-z0-9_-]+)\/\d{4}\/\d\d\/\d\d\/\d\d-\d\d-\d\d\.mp4$/;
db.rec ||= {};

async function bridgeRecord(camera, action) {
  const r = await fetch(`${BRIDGE_API}/cameras/${camera}/record`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`El puente de Wyze respondió ${r.status}`);
}
// El puente contesta "listo" aunque la cámara no dé video, y no guarda nada. Se da por
// empezada recién cuando aparece un archivo nuevo con algo adentro.
const REC_START_MS = Number(process.env.GRABAR_ESPERA_MS || 45000);
async function startRecording(camera, by) {
  const mine = () => listClips([camera]).filter((c) => c.size > 0);
  const before = new Set(mine().map((c) => c.id));
  const now = () => Math.floor(Date.now() / 1000);
  // Se anota antes de empezar: si este programa se reinicia en el medio, igual se corta sola.
  db.rec[camera] = { since: now(), by, pending: true };
  save();
  try {
    await bridgeRecord(camera, 'start');
    const limit = Date.now() + REC_START_MS;
    while (!mine().some((c) => !before.has(c.id))) {
      if (Date.now() > limit) throw new Error('la cámara no está dando video');
      await new Promise((ok) => setTimeout(ok, 1000));
    }
    db.rec[camera] = { since: now(), by };
    save();
  } catch (e) {
    // Si tampoco se puede cortar, queda anotada y la corta stopForgotten.
    await stopRecording(camera).catch(() => {});
    throw e;
  }
}
async function stopRecording(camera) {
  await bridgeRecord(camera, 'stop');
  delete db.rec[camera];
  save();
}
async function stopForgotten() {
  for (const [camera, r] of Object.entries(db.rec)) {
    if (Date.now() / 1000 - r.since < (r.pending ? 120 : REC_MAX_SEC)) continue;
    await stopRecording(camera).catch((e) => {
      console.log('no se pudo cortar la grabación de', camera, e.message);
      if (r.pending) delete db.rec[camera]; // nunca llegó a grabar: no se insiste para siempre
    });
  }
}

// ---------- cámaras de otras casas ----------
// Las que no tienen conexión directa entran por otro camino (WebRTC), pero el puente lo
// olvida cada vez que se reinicia y solo lo vuelve a buscar si falla el canal grande. La
// app pide el chico, así que acá se recuerda cuáles son y se les pide el grande una vez.
const BRIDGE_RTSP = process.env.BRIDGE_RTSP || 'wyze-bridge:8554';
db.remote ||= {};
let bridgeStart = '';
let nudges = {};

function nudge(camera) {
  const [host, port] = BRIDGE_RTSP.split(':');
  return new Promise((done) => {
    const s = net.connect(Number(port), host, () =>
      s.write(`DESCRIBE rtsp://${BRIDGE_RTSP}/${camera} RTSP/1.0\r\nCSeq: 1\r\nAccept: application/sdp\r\n\r\n`));
    s.setTimeout(20000, () => s.destroy());
    s.on('data', () => s.destroy());
    s.on('error', () => {});
    s.on('close', done);
  });
}
async function wakeRemote() {
  const m = await getJson(`${BRIDGE_API}/metrics`);
  if (m.bridge?.started_at !== bridgeStart) {
    bridgeStart = m.bridge?.started_at;
    nudges = {};
  }
  let learned = false;
  for (const c of m.cameras || []) {
    if (!CAMERA.test(c.name)) continue;
    if (c.protocol_forced) {
      if (!db.remote[c.name]) learned = db.remote[c.name] = true;
    } else if (db.remote[c.name] && c.protocol === 'tutk' && (nudges[c.name] || 0) < 3) {
      nudges[c.name] = (nudges[c.name] || 0) + 1;
      console.log('buscando otro camino para', c.name);
      await nudge(c.name);
    }
  }
  if (learned) save();
}

function listClips(allowed) {
  let files = [];
  try {
    files = fs.readdirSync(REC_DIR, { recursive: true }).map((f) => String(f).replace(/\\/g, '/'));
  } catch {
    return [];
  }
  const clips = [];
  for (const id of files) {
    const m = id.match(CLIP);
    if (!m || (allowed && !allowed.includes(m[1]))) continue;
    try {
      const st = fs.statSync(`${REC_DIR}/${id}`);
      clips.push({ id, camera: m[1], end: Math.floor(st.mtimeMs / 1000), size: st.size });
    } catch {}
  }
  clips.sort((a, b) => b.end - a.end);
  // El último de una cámara que está grabando todavía no se puede abrir.
  const open = new Set();
  for (const c of clips) {
    if (db.rec[c.camera] && !db.rec[c.camera].pending && !open.has(c.camera)) {
      open.add(c.camera);
      c.recording = true;
    }
  }
  return clips.slice(0, 500);
}

function sendClip(req, res, file) {
  let size;
  try {
    size = fs.statSync(file).size;
  } catch {
    return send(res, 404, { error: 'Ese video ya no está' });
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0;
  let end = size - 1;
  if (m && (m[1] || m[2])) {
    start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    if (m[1] && m[2]) end = Math.min(end, Number(m[2]));
    if (start > end) return res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
  } else if (!size) return send(res, 404, { error: 'El video está vacío' });
  res.writeHead(m ? 206 : 200, {
    'Content-Type': 'video/mp4',
    'Accept-Ranges': 'bytes',
    'Content-Length': end - start + 1,
    ...(m ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
  });
  const s = fs.createReadStream(file, { start, end });
  s.on('error', () => res.destroy());
  res.on('close', () => s.destroy());
  s.pipe(res);
}

// ---------- rutas ----------
const routes = async (req, res) => {
  const url = new URL(req.url, 'http://x');
  // Con o sin /avisos adelante (tailscale serve puede sacarlo).
  const path = url.pathname.replace(/^\/avisos(?=\/|$)/, '') || '/';

  if (req.method === 'GET' && path === '/salud') {
    return send(res, 200, { ok: !!lastOk && Date.now() - lastOk < 60000, devices: Object.keys(db.devices).length, lastError, sent: DRY ? db.sent : db.sent.length });
  }

  // Foto del aviso: la pide el teléfono con la clave de ese teléfono, sin sesión.
  const foto = path.match(/^\/foto\/([\w.-]+)$/);
  if (req.method === 'GET' && foto) {
    const k = url.searchParams.get('k') || '';
    const dev = Object.values(db.devices).find((d) => d.key && k.length === d.key.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(d.key)));
    if (!dev) return send(res, 403, { error: 'clave' });
    try {
      const r = await getJson(`${FRIGATE_API}/review/${encodeURIComponent(foto[1])}`);
      if (dev.allowed && !dev.allowed.includes(r.camera)) return send(res, 403, { error: 'cámara' });
      const p = String(r.thumb_path || '').replace(/^\/media\/frigate\//, '');
      if (!p) return send(res, 404, {});
      return pipeFrom(`${FRIGATE_API.replace(/\/api$/, '')}/${p}`, res);
    } catch {
      return send(res, 404, {});
    }
  }

  const prof = await profileOf(req);
  if (!prof) return send(res, 401, { error: 'Sesión no válida' });
  const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readBody(req);
  const token = body.token || url.searchParams.get('token') || '';
  const isAdmin = prof.role === 'admin';
  const allowed = isAdmin ? null : prof.allowed;

  if (path === '/deteccion' && req.method === 'GET') return send(res, 200, { on: db.detect });
  if (path === '/deteccion' && req.method === 'POST') {
    if (!isAdmin) return send(res, 403, { error: 'Solo admin' });
    const before = db.detect;
    db.detect = !!body.on;
    try {
      const cameras = await applyDetect();
      save();
      return send(res, 200, { on: db.detect, cameras });
    } catch (e) {
      db.detect = before;
      return send(res, 502, { error: `No se pudo cambiar: ${e.message}` });
    }
  }

  if (path === '/grabar' && req.method === 'GET') {
    const active = Object.entries(db.rec)
      .filter(([c, r]) => !r.pending && (!allowed || allowed.includes(c)))
      .map(([camera, r]) => ({ camera, since: r.since }));
    return send(res, 200, { active, maxSeconds: REC_MAX_SEC, clips: listClips(allowed) });
  }
  if (path === '/grabar' && req.method === 'POST') {
    if (!isAdmin) return send(res, 403, { error: 'Solo el admin puede grabar' });
    const camera = String(body.camera || '');
    if (!CAMERA.test(camera)) return send(res, 400, { error: 'Falta la cámara' });
    try {
      if (body.on) {
        const disk = fs.statfsSync(REC_DIR);
        if (disk.bavail * disk.bsize < REC_MIN_FREE) return send(res, 507, { error: 'Queda poco lugar en el disco del server' });
        if (db.rec[camera]?.pending) return send(res, 409, { error: 'Ya está empezando' });
        if (!db.rec[camera]) await startRecording(camera, prof.username);
      } else await stopRecording(camera);
    } catch (e) {
      return send(res, 502, { error: `No se pudo ${body.on ? 'empezar' : 'cortar'} la grabación: ${e.message}` });
    }
    return send(res, 200, { recording: !!body.on, since: db.rec[camera]?.since ?? null });
  }
  if (path === '/grabar/video' && (req.method === 'GET' || req.method === 'DELETE')) {
    const id = url.searchParams.get('id') || '';
    const clip = id.match(CLIP);
    if (!clip) return send(res, 400, { error: 'Video no válido' });
    if (allowed && !allowed.includes(clip[1])) return send(res, 403, { error: 'cámara' });
    if (req.method === 'GET') return sendClip(req, res, `${REC_DIR}/${id}`);
    if (!isAdmin) return send(res, 403, { error: 'Solo el admin puede borrar' });
    if (listClips(null).some((c) => c.id === id && c.recording)) return send(res, 409, { error: 'Todavía se está grabando' });
    fs.rmSync(`${REC_DIR}/${id}`, { force: true });
    return send(res, 200, { ok: true });
  }

  // Los nombres de los programas del server solo los ve el admin.
  if (path === '/cpu' && req.method === 'GET') {
    if (!isAdmin) return send(res, 403, { error: 'Solo admin' });
    const r = cpuReport();
    return r ? send(res, 200, r) : send(res, 404, { error: 'Todavía no hay mediciones' });
  }

  if (path === '/resumen' && req.method === 'GET') {
    const now = Date.now() / 1000;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    try {
      return send(res, 200, await summaryFor(allowed, start.getTime() / 1000, now));
    } catch (e) {
      return send(res, 502, { error: e.message });
    }
  }

  if (!/^ExponentPushToken\[[\w-]+\]$|^ExpoPushToken\[[\w-]+\]$/.test(token)) return send(res, 400, { error: 'Falta el token del teléfono' });
  const dev = db.devices[token];
  const mine = dev && dev.username === prof.username;

  if (path === '/registro' && req.method === 'POST') {
    const base = typeof body.base === 'string' && /^https:\/\/[\w.-]+(:\d+)?$/.test(body.base) ? body.base : '';
    db.devices[token] = {
      ...(mine ? dev : {}),
      token,
      username: prof.username,
      allowed,
      base,
      key: (mine && dev.key) || crypto.randomBytes(18).toString('base64url'),
      platform: String(body.platform || ''),
      prefs: { ...DEFAULT_PREFS, ...(mine ? dev.prefs : {}) },
      updated: Date.now(),
    };
    save();
    return send(res, 200, { prefs: db.devices[token].prefs });
  }
  if (!mine) return send(res, 404, { error: 'Este teléfono no está registrado' });

  if (path === '/ajustes' && req.method === 'GET') return send(res, 200, { prefs: { ...DEFAULT_PREFS, ...dev.prefs } });
  if (path === '/ajustes' && req.method === 'PUT') {
    const p = body.prefs || {};
    const next = { ...DEFAULT_PREFS, ...dev.prefs };
    if (typeof p.enabled === 'boolean') next.enabled = p.enabled;
    if (p.severity === 'alert' || p.severity === 'all') next.severity = p.severity;
    if (Array.isArray(p.cameras)) next.cameras = p.cameras.filter((c) => typeof c === 'string').slice(0, 200);
    if (Array.isArray(p.labels)) next.labels = p.labels.filter((c) => typeof c === 'string').slice(0, 50);
    if (typeof p.muteUntil === 'number') next.muteUntil = p.muteUntil;
    if (p.quiet && typeof p.quiet === 'object')
      next.quiet = { on: !!p.quiet.on, from: /^\d\d:\d\d$/.test(p.quiet.from) ? p.quiet.from : next.quiet.from, to: /^\d\d:\d\d$/.test(p.quiet.to) ? p.quiet.to : next.quiet.to };
    if (p.mode === 'casa' || p.mode === 'fuera') next.mode = p.mode;
    if (typeof p.cooldown === 'number') next.cooldown = Math.max(0, Math.min(3600, Math.round(p.cooldown)));
    if (typeof p.summary === 'boolean') next.summary = p.summary;
    dev.prefs = next;
    save();
    return send(res, 200, { prefs: next });
  }
  if (path === '/prueba' && req.method === 'POST') {
    await push([{ to: token, title: 'Aviso de prueba', body: 'Si ves esto, los avisos andan.', sound: 'default', channelId: 'alertas', data: {} }]);
    return send(res, 200, { ok: true });
  }
  if (path === '/registro' && req.method === 'DELETE') {
    delete db.devices[token];
    save();
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'No existe' });
};

http
  .createServer((req, res) => {
    routes(req, res).catch((e) => {
      console.log('error:', e.message);
      if (!res.headersSent) send(res, 500, { error: 'error interno' });
    });
  })
  .listen(PORT, () => console.log(`Avisos escuchando en ${PORT}${DRY ? ' (prueba, sin mandar)' : ''}`));

loadNames();
setInterval(loadNames, 300000);
setInterval(poll, POLL_MS);
setInterval(maybeDailySummary, 60000);
setInterval(stopForgotten, 30000);
// Si Frigate se reinicia puede volver con las cámaras encendidas: se corrige solo.
setInterval(() => applyDetect().catch(() => {}), 30000);
let waking = false;
setInterval(() => {
  if (waking) return;
  waking = true;
  wakeRemote().catch(() => {}).finally(() => (waking = false));
}, Number(process.env.DESPERTAR_MS || 30000));
stopForgotten();
poll();
