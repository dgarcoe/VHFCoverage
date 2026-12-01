import { linkMargins, project, readTerrain } from './model.mjs';

import { readOpenTerrain } from './open-terrain.mjs';

const form = document.querySelector('#scenario');
const hints = {
  auto: 'Se descargan las teselas de elevación de la zona.',
  hgt: 'Selecciona los archivos HGT que cubren la zona.',
  free: 'Calcula la pérdida sin considerar obstáculos del terreno.',
};
const modelLabels = {
  auto: 'Mapzen Terrarium y difracción simple',
  hgt: 'SRTM y difracción simple',
  free: 'Espacio libre',
};
const csvModels = { auto: 'Mapzen_Terrarium_difraccion_simple', hgt: 'SRTM_difraccion_simple', free: 'espacio_libre' };
const files = document.querySelector('#tiles');
const run = document.querySelector('#run');
const download = document.querySelector('#download');
const status = document.querySelector('#status');
const point = document.querySelector('#point');
const buttons = [...document.querySelectorAll('[data-layer]')];
const colors = { good: '#007a63', weak: '#ba7300', bad: '#bb375e', unknown: '#64748b' };
const format = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });
const map = L.map('map', { preferCanvas: true }).setView([40.78, -4.05], 10);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
const overlay = L.layerGroup().addTo(map);
const marker = L.marker([40.78, -4.05], { zIndexOffset: 1000, title: 'Repetidor' }).addTo(map);
let activeLayer = 'both';
let result = null;
let busy = false;

function color(margin, reserve) {
  if (margin === null) return colors.unknown;
  if (margin < 0) return colors.bad;
  return margin < reserve ? colors.weak : colors.good;
}

function render() {
  if (!result) return;
  overlay.clearLayers();
  point.textContent = '';
  const { config, cells, missing, zoom, spacing } = result;
  let known = 0;
  let served = 0;
  for (const cell of cells) {
    const margin = cell[activeLayer];
    if (margin !== null) {
      known++;
      if (margin >= config.reserve) served++;
    }
    const fillColor = color(margin, config.reserve);
    L.polygon(cell.corners, { stroke: true, color: fillColor, weight: 1, fillColor, fillOpacity: 0.54, opacity: 0.54 })
      .on('click', () => {
        point.textContent = margin === null
          ? 'Este trayecto contiene puntos sin elevación disponible.'
          : `Subida ${format.format(cell.up)} dB · Bajada ${format.format(cell.down)} dB · Limita la ${cell.up <= cell.down ? 'subida' : 'bajada'}.`;
      }).addTo(overlay);
  }
  const percentage = known ? `${format.format(100 * served / known)} % de celdas evaluadas cumplen el margen.` : 'Sin celdas evaluables.';
  status.textContent = `${percentage} ${known} de ${cells.length} evaluadas · Paso ${format.format(spacing)} m · ${modelLabels[config.terrain]}${zoom === null ? '' : ` (zoom ${zoom})`}.${missing ? ` Teselas sin cargar: ${missing}.` : ''}`;
}

function discardResult() {
  if (!result) return;
  result = null;
  overlay.clearLayers();
  download.disabled = true;
  point.textContent = '';
  status.textContent = 'Parámetros modificados. Calcula la cobertura para actualizar el mapa.';
}

form.addEventListener('input', discardResult);
form.elements.terrain.addEventListener('change', () => {
  const mode = form.elements.terrain.value;
  document.querySelector('#hgt-field').hidden = mode !== 'hgt';
  files.required = mode === 'hgt';
  document.querySelector('#terrain').textContent = hints[mode];
});
files.addEventListener('change', () => {
  discardResult();
  document.querySelector('#terrain').textContent = files.files.length
    ? `${files.files.length} archivos seleccionados. Los trayectos con huecos quedan sin datos.`
    : hints.hgt;
});
map.on('click', ({ latlng }) => {
  if (busy) return;
  form.elements.lat.value = latlng.lat.toFixed(5);
  form.elements.lon.value = latlng.wrap().lng.toFixed(5);
  marker.setLatLng(latlng);
  discardResult();
});
buttons.forEach(button => button.addEventListener('click', () => {
  activeLayer = button.dataset.layer;
  buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  render();
}));

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  discardResult();
  const config = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, key === 'terrain' ? value : Number(value)]));
  const selectedFiles = [...files.files];
  busy = true;
  for (const element of form.elements) element.disabled = true;
  run.textContent = 'Calculando…';
  status.textContent = 'Calculando los márgenes de los dos enlaces…';
  try {
    let elevation = null;
    let missing = 0;
    let zoom = null;
    if (config.terrain === 'auto') {
      status.textContent = 'Descargando el relieve de la zona…';
      ({ elevation, missing, zoom } = await readOpenTerrain(config));
    }
    if (config.terrain === 'hgt') elevation = await readTerrain(selectedFiles);
    status.textContent = 'Calculando los márgenes de los dos enlaces…';
    const radius = config.radius * 1000;
    const spacing = radius / 24;
    const half = spacing / 2;
    const locate = (east, north) => {
      const [lat, lon] = project(config.lat, config.lon, east, north);
      return [lat, lon - 360 * Math.round((lon - config.lon) / 360)];
    };
    const cells = [];
    for (let row = -24; row <= 24; row++) {
      await new Promise(resolve => setTimeout(resolve, 0));
      for (let col = -24; col <= 24; col++) {
        const east = col * spacing;
        const north = row * spacing;
        if (Math.hypot(east, north) > radius) continue;
        const [lat, lon] = project(config.lat, config.lon, east, north);
        const corners = [
          locate(east - half, north - half), locate(east + half, north - half),
          locate(east + half, north + half), locate(east - half, north + half),
        ];
        cells.push({ lat, lon, corners, ...linkMargins(config, elevation, east, north) });
      }
    }
    result = { config, cells, spacing, missing, zoom };
    marker.setLatLng([config.lat, config.lon]);
    map.fitBounds(L.latLngBounds([locate(-radius, -radius), locate(radius, radius)]), { padding: [12, 12] });
    render();
    download.disabled = false;
  } catch (error) {
    status.textContent = error.message || 'No se pudo completar el cálculo.';
  } finally {
    busy = false;
    for (const element of form.elements) element.disabled = false;
    run.textContent = 'Calcular cobertura';
  }
});

download.addEventListener('click', () => {
  if (!result) return;
  const { cells, config } = result;
  const rows = ['latitud,longitud,margen_subida_db,margen_bajada_db,margen_bidireccional_db,margen_exigido_db,modelo'];
  for (const cell of cells) {
    rows.push([cell.lat.toFixed(6), cell.lon.toFixed(6), cell.up?.toFixed(2), cell.down?.toFixed(2),
      cell.both?.toFixed(2), config.reserve, csvModels[config.terrain]].join(','));
  }
  const url = URL.createObjectURL(new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'vhf-cobertura.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
