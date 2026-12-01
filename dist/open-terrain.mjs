const tileSize = 256;
const radians = Math.PI / 180;
const source = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const maxTiles = 64;

function pixel(lat, lon, zoom) {
  const size = tileSize * 2 ** zoom;
  return [
    Math.floor(size * (lon + 180) / 360),
    Math.floor(size * (1 - Math.asinh(Math.tan(lat * radians)) / Math.PI) / 2),
  ];
}

export function terrainTiles(lat, lon, radiusKm) {
  const arc = radiusKm * 1000 / 6371000;
  const deltaLat = arc / radians;
  const deltaLon = Math.asin(Math.sin(arc) / Math.cos(lat * radians)) / radians;

  for (let zoom = 12; zoom >= 0; zoom--) {
    const [left, top] = pixel(lat + deltaLat, lon - deltaLon, zoom).map(value => Math.floor(value / tileSize));
    const [right, bottom] = pixel(lat - deltaLat, lon + deltaLon, zoom).map(value => Math.floor(value / tileSize));
    if ((right - left + 1) * (bottom - top + 1) > maxTiles) continue;
    const coordinates = [];
    const width = 2 ** zoom;
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) coordinates.push([((x % width) + width) % width, y]);
    }
    return { zoom, coordinates };
  }
}

async function fetchTile(zoom, x, y, context) {
  const response = await fetch(`${source}/${zoom}/${x}/${y}.png`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  try {
    if (image.width !== tileSize || image.height !== tileSize) throw new Error('Tamaño de tesela inesperado');
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, tileSize, tileSize).data;
  } finally {
    image.close();
  }
}

export async function readOpenTerrain(config) {
  const { zoom, coordinates } = terrainTiles(config.lat, config.lon, config.radius);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = tileSize;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const tiles = new Map();

  for (let index = 0; index < coordinates.length; index += 8) {
    await Promise.allSettled(coordinates.slice(index, index + 8).map(async ([x, y]) => {
      tiles.set(`${x}/${y}`, await fetchTile(zoom, x, y, context));
    }));
  }

  const elevation = (lat, lon) => {
    const [x, y] = pixel(lat, lon, zoom);
    const data = tiles.get(`${Math.floor(x / tileSize)}/${Math.floor(y / tileSize)}`);
    if (!data) return null;
    const offset = 4 * ((y % tileSize) * tileSize + x % tileSize);
    if (!data[offset + 3]) return null;
    return data[offset] * 256 + data[offset + 1] + data[offset + 2] / 256 - 32768;
  };

  if (elevation(config.lat, config.lon) === null) {
    throw new Error('No se pudo cargar el relieve del repetidor. Reintenta o elige archivos HGT.');
  }
  return { elevation, missing: coordinates.length - tiles.size, zoom };
}
