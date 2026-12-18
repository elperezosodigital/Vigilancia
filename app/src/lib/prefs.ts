import * as SecureStore from 'expo-secure-store';

// Preferencias chicas que la app recuerda en el teléfono (filtros, bloqueo).
export async function getPref<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await SecureStore.getItemAsync(`vigilancia.${key}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function setPref<T>(key: string, value: T): Promise<void> {
  try {
    await SecureStore.setItemAsync(`vigilancia.${key}`, JSON.stringify(value));
  } catch {
    // no es grave si no se guarda
  }
}
