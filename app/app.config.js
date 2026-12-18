// Agrega el archivo de Firebase (avisos en Android) solo si está en la carpeta app/.
// Se baja de console.firebase.google.com (ver README, "Avisos al teléfono").
const fs = require('node:fs');
const path = require('node:path');

module.exports = ({ config }) => {
  const google = path.join(__dirname, 'google-services.json');
  if (fs.existsSync(google)) {
    config.android = { ...config.android, googleServicesFile: './google-services.json' };
  }
  return config;
};
