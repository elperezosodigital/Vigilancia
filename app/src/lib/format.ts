export function timeText(t: number): string {
  const d = new Date(t * 1000);
  return d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}

export function dateTimeText(t: number): string {
  const d = new Date(t * 1000);
  return d.toLocaleString('es', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function bytesText(mb: number): string {
  if (mb >= 1024 * 1024) return `${(mb / 1024 / 1024).toFixed(1)} TB`;
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}
