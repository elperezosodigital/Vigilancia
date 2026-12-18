// Colores y letras de El Perezoso Digital (mismos que elperezosodigital.com).
export const brand = {
  verdeNoche: '#013A30',
  verdeSelva: '#02573D',
  verdeHoja: '#0E7A4C',
  menta: '#5EE08A',
  crema: '#F7F4EC',
  crema2: '#EFE9DC',
  cafe: '#7A4A22',
  tinta: '#1E2A25',
  tintaSuave: '#4C5A53',
};

// Tema oscuro verde para mirar cámaras (los videos se ven mejor sobre fondo oscuro).
export const colors = {
  bg: '#012A22',
  panel: brand.verdeNoche,
  tile: '#03463A',
  border: brand.verdeSelva,
  text: brand.crema,
  muted: '#A7C2B5',
  accent: brand.menta,
  onAccent: brand.verdeNoche,
  danger: '#FF6B6B',
  solar: '#E9B949',
};

// Nombres con los que se cargan las tipografías en _layout.tsx.
export const fonts = {
  display: 'PerezosoDisplay', // títulos (como "EL PEREZOSO" del logo)
  digital: 'PerezosoDigital', // botones, pestañas y etiquetas (como "DIGITAL")
};
