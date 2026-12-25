import { api, type Session } from './frigate';

// Botón Grabar: lo atiende el programa "avisos" del server (/avisos/grabar).

export type Clip = { id: string; camera: string; end: number; size: number; recording?: boolean };
export type Recordings = { active: { camera: string; since: number }[]; maxSeconds: number; clips: Clip[] };

export function fetchRecordings(session: Session): Promise<Recordings> {
  return api<Recordings>(session, '/avisos/grabar', { fresh: true });
}

export function setRecording(session: Session, camera: string, on: boolean) {
  return api<{ recording: boolean; since: number | null }>(session, '/avisos/grabar', {
    method: 'POST',
    body: { camera, on },
    timeoutMs: 70000, // el server espera hasta ver que la cámara está grabando de verdad
  });
}

export function clipUrl(session: Session, id: string): string {
  return `${session.server}/avisos/grabar/video?id=${encodeURIComponent(id)}`;
}

export function deleteClip(session: Session, id: string) {
  return api(session, `/avisos/grabar/video?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
}
