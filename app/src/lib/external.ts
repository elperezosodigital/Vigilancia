import { Linking, Platform } from 'react-native';

// Cámaras que todavía no pasan por el server y se ven en la app de su marca.
// Aparecen en el mosaico con un botón que abre esa app (en la pestaña "Todas"
// y en la pestaña del grupo indicado). Cuando el server las soporte, se borran de acá.
export type ExternalCamera = {
  id: string;
  label: string;
  note: string;
  group: string;
  iosStoreId: string;
  androidPackage: string;
};

export const EXTERNAL_CAMERAS: ExternalCamera[] = [
  {
    id: 'eufy-solares',
    label: 'Eufy solares (2)',
    note: 'SoloCam E42 · se ven en la app Eufy',
    group: 'Eufy',
    iosStoreId: '1424956516',
    androidPackage: 'com.oceanwing.battery.cam',
  },
];

// Abre la ficha de la app en la tienda, que muestra el botón "Abrir" si ya está
// instalada (o "Obtener" si no). No hace falta código nativo extra.
export async function openExternalApp(cam: ExternalCamera): Promise<void> {
  const url =
    Platform.OS === 'ios'
      ? `itms-apps://apps.apple.com/app/id${cam.iosStoreId}`
      : `market://details?id=${cam.androidPackage}`;
  const web =
    Platform.OS === 'ios'
      ? `https://apps.apple.com/app/id${cam.iosStoreId}`
      : `https://play.google.com/store/apps/details?id=${cam.androidPackage}`;
  try {
    await Linking.openURL(url);
  } catch {
    await Linking.openURL(web);
  }
}
