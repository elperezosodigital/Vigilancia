import * as Updates from 'expo-updates';

// Mejoras de la app sin pasar por TestFlight ni la tienda (EAS Update).
// Solo baja cambios de pantallas y lógica; si una mejora necesita piezas nativas
// nuevas, hace falta instalar la versión nueva desde TestFlight o el APK.

export type UpdateResult = 'none' | 'ready' | 'disabled';

export function versionText(): string {
  if (!Updates.isEnabled) return 'Versión de prueba (sin actualizaciones)';
  if (Updates.isEmbeddedLaunch || !Updates.createdAt) return 'Versión instalada';
  return `Mejora del ${Updates.createdAt.toLocaleDateString()} ${Updates.createdAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

export async function checkAndDownload(): Promise<UpdateResult> {
  if (!Updates.isEnabled) return 'disabled';
  const check = await Updates.checkForUpdateAsync();
  if (!check.isAvailable) return 'none';
  await Updates.fetchUpdateAsync();
  return 'ready';
}

export const restartApp = () => Updates.reloadAsync();
