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
const legend = document.querySelector('#legend');
const terrainButton = document.querySelector('[data-layer=terrain]');
const buttons = [...document.querySelectorAll('[data-layer]')];
const cellsPerRadius = 36;
const unknownColor = '#64748b';
const format = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });
const map = L.map('map', { preferCanvas: true }).setView([40.78, -4.05], 10);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
const overlay = L.layerGroup().addTo(map);
const marker = L.marker([40.78, -4.05], { draggable: true, zIndexOffset: 1000, title: 'Arrastra para mover el repetidor' }).addTo(map);
let activeLayer = 'both';
let result = null;
let busy = false;

function scaleFor(reserve) {
  if (activeLayer === 'terrain') return [
    [0, '#d7e8ed', '0 a <3 dB'],
    [3, '#77b8c5', '3 a <10 dB'],
    [10, '#4168ab', '10 a <20 dB'],
    [20, '#633698', '20 a <30 dB'],
    [30, '#421567', '≥30 dB'],
  ];
  return [
    [-Infinity, '#bb375e', '<0 dB'],
    ...(reserve > 0 ? [[0, '#ba7300', `0 a <${format.format(reserve)} dB`]] : []),
    [reserve, '#a7d68c', `${format.format(reserve)} a <${format.format(reserve + 10)} dB`],
    [reserve + 10, '#5ab87f', `${format.format(reserve + 10)} a <${format.format(reserve + 20)} dB`],
    [reserve + 20, '#007d75', `${format.format(reserve + 20)} a <${format.format(reserve + 30)} dB`],
    [reserve + 30, '#09465d', `≥${format.format(reserve + 30)} dB`],
  ];
}

function showLegend(scale) {
  legend.replaceChildren(...[...scale, [null, unknownColor, 'Sin datos']].map(([, color, label]) => {
    const item = document.createElement('span');
    const swatch = document.createElement('i');
    swatch.style.backgroundColor = color;
    item.append(swatch, label);
    return item;
  }));
}

function describeCell(cell) {
  if (cell.both === null) return 'Este trayecto contiene puntos sin elevación disponible.';
  return `<strong>Trayecto de ${format.format(cell.distance / 1000)} km</strong><br>
    Subida: ${format.format(cell.up)} dB de margen · ${format.format(cell.freeUp)} dB de pérdida en espacio libre + ${format.format(cell.diffractionUp)} dB por difracción.<br>
    Bajada: ${format.format(cell.down)} dB de margen · ${format.format(cell.freeDown)} dB de pérdida en espacio libre + ${format.format(cell.diffractionDown)} dB por difracción.<br>
    Limita la ${cell.up <= cell.down ? 'subida' : 'bajada'}.`;
}

function render() {
  if (!result) return;
  map.closePopup();
  overlay.clearLayers();
  const { config, cells, missing, zoom, spacing } = result;
  const scale = scaleFor(config.reserve);
  showLegend(scale);
  let known = 0;
  let served = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const cell of cells) {
    const value = activeLayer === 'terrain' && cell.both !== null
      ? Math.max(cell.diffractionUp, cell.diffractionDown)
      : cell[activeLayer] ?? null;
    if (value !== null) {
      known++;
      if (value >= config.reserve) served++;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    const fillColor = value === null ? unknownColor : scale.findLast(([threshold]) => value >= threshold)[1];
    L.polygon(cell.corners, {
      stroke: true, color: fillColor, weight: 1, fillColor, fillOpacity: 0.62, opacity: 0.62, bubblingMouseEvents: false,
    }).bindPopup(() => describeCell(cell)).addTo(overlay);
  }
  const range = known ? `${format.format(min)} a ${format.format(max)} dB` : '';
  const summary = activeLayer === 'terrain'
    ? `Pérdida adicional estimada: ${range || 'sin datos'}.`
    : known
      ? `${format.format(100 * served / known)} % cumple el margen de ${format.format(config.reserve)} dB · Rango: ${range}.`
      : 'Sin celdas evaluables.';
  status.textContent = `${summary} ${known} de ${cells.length} celdas evaluadas · Paso ${format.format(spacing)} m · ${modelLabels[config.terrain]}${zoom === null ? '' : ` (zoom ${zoom})`}.${missing ? ` Teselas sin cargar: ${missing}.` : ''} Pulsa una celda para ver el cálculo.`;
}

function discardResult() {
  if (!result) return;
  result = null;
  map.closePopup();
  overlay.clearLayers();
  legend.replaceChildren();
  download.disabled = true;
  terrainButton.disabled = true;
  if (activeLayer === 'terrain') selectLayer('both');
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
function placeMarker(latlng) {
  if (busy) return;
  form.elements.lat.value = latlng.lat.toFixed(5);
  form.elements.lon.value = latlng.wrap().lng.toFixed(5);
  marker.setLatLng(latlng);
  discardResult();
  status.textContent = 'Posición actualizada. Pulsa Calcular cobertura.';
}

map.on('click', ({ latlng }) => placeMarker(latlng));
marker.on('dragend', () => placeMarker(marker.getLatLng()));

function selectLayer(layer) {
  activeLayer = layer;
  buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.layer === layer)));
  render();
}

buttons.forEach(button => button.addEventListener('click', () => selectLayer(button.dataset.layer)));

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  discardResult();
  const config = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, key === 'terrain' ? value : Number(value)]));
  const selectedFiles = [...files.files];
  busy = true;
  marker.dragging.disable();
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
    const spacing = radius / cellsPerRadius;
    const half = spacing / 2;
    const locate = (east, north) => {
      const [lat, lon] = project(config.lat, config.lon, east, north);
      return [lat, lon - 360 * Math.round((lon - config.lon) / 360)];
    };
    const cells = [];
    for (let row = -cellsPerRadius; row <= cellsPerRadius; row++) {
      await new Promise(resolve => setTimeout(resolve, 0));
      for (let col = -cellsPerRadius; col <= cellsPerRadius; col++) {
        if (col ** 2 + row ** 2 > cellsPerRadius ** 2) continue;
        const east = col * spacing;
        const north = row * spacing;
        const [lat, lon] = project(config.lat, config.lon, east, north);
        const corners = [
          locate(east - half, north - half), locate(east + half, north - half),
          locate(east + half, north + half), locate(east - half, north + half),
        ];
        cells.push({ lat, lon, corners, distance: Math.hypot(east, north), ...linkMargins(config, elevation, east, north) });
      }
    }
    result = { config, cells, spacing, missing, zoom };
    marker.setLatLng([config.lat, config.lon]);
    map.fitBounds(L.latLngBounds([locate(-radius, -radius), locate(radius, radius)]), { padding: [12, 12] });
    render();
    download.disabled = false;
    terrainButton.disabled = config.terrain === 'free';
  } catch (error) {
    status.textContent = error.message || 'No se pudo completar el cálculo.';
  } finally {
    busy = false;
    marker.dragging.enable();
    for (const element of form.elements) element.disabled = false;
    run.textContent = 'Calcular cobertura';
  }
});

download.addEventListener('click', () => {
  if (!result) return;
  const { cells, config } = result;
  const rows = ['latitud,longitud,margen_subida_db,margen_bajada_db,margen_bidireccional_db,margen_exigido_db,modelo,distancia_m,perdida_espacio_libre_subida_db,perdida_espacio_libre_bajada_db,difraccion_subida_db,difraccion_bajada_db'];
  for (const cell of cells) {
    rows.push([cell.lat.toFixed(6), cell.lon.toFixed(6), cell.up?.toFixed(2), cell.down?.toFixed(2),
      cell.both?.toFixed(2), config.reserve, csvModels[config.terrain], cell.distance.toFixed(1),
      cell.freeUp?.toFixed(2), cell.freeDown?.toFixed(2), cell.diffractionUp?.toFixed(2), cell.diffractionDown?.toFixed(2)].join(','));
  }
  const url = URL.createObjectURL(new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'vhf-cobertura.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
