import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { authHeaders, type Session } from './frigate';

// Baja un video o una foto del server y abre el menú de compartir del teléfono
// (WhatsApp, Guardar en Fotos, Mail, etc.).
export async function downloadAndShare(session: Session, url: string, fileName: string): Promise<void> {
  const target = new File(Paths.cache, fileName);
  if (target.exists) target.delete();
  const file = await File.downloadFileAsync(url, target, { headers: authHeaders(session), idempotent: true });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Este teléfono no permite compartir archivos.');
  const isVideo = fileName.endsWith('.mp4');
  await Sharing.shareAsync(file.uri, {
    mimeType: isVideo ? 'video/mp4' : 'image/jpeg',
    UTI: isVideo ? 'public.mpeg-4' : 'public.jpeg',
    dialogTitle: 'Compartir',
  });
}

export function stampForFile(time: number): string {
  const d = new Date(time * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
