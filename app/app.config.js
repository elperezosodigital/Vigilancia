// Ajustes que dependen de archivos o cuentas de cada uno:
// - Firebase (avisos en Android): solo si google-services.json está en app/.
// - Actualizaciones sin pasar por la tienda (EAS Update): solo después de "eas init",
//   que escribe el número del proyecto en app.json.
const fs = require('node:fs');
const path = require('node:path');

module.exports = ({ config }) => {
  const google = path.join(__dirname, 'google-services.json');
  if (fs.existsSync(google)) {
    config.android = { ...config.android, googleServicesFile: './google-services.json' };
  }
  const projectId = config.extra?.eas?.projectId;
  if (projectId) {
    config.updates = { ...config.updates, url: `https://u.expo.dev/${projectId}`, checkAutomatically: 'ON_LOAD', fallbackToCacheTimeout: 0 };
  }
  return config;
};
