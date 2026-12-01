const earth = 6371000;
const radians = Math.PI / 180;
const effectiveEarth = earth * 4 / 3;

export function project(lat, lon, east, north) {
  const phi = lat * radians;
  const bearing = Math.atan2(east, north);
  const arc = Math.hypot(east, north) / earth;
  const latitude = Math.asin(Math.sin(phi) * Math.cos(arc) + Math.cos(phi) * Math.sin(arc) * Math.cos(bearing));
  const longitude = lon * radians + Math.atan2(Math.sin(bearing) * Math.sin(arc) * Math.cos(phi), Math.cos(arc) - Math.sin(phi) * Math.sin(latitude));
  return [latitude / radians, ((longitude / radians + 540) % 360) - 180];
}

export async function readTerrain(files) {
  const tiles = new Map();
  for (const file of files) {
    const match = /^([NS])(\d{2})([EW])(\d{3})\.hgt$/i.exec(file.name);
    const size = Math.sqrt(file.size / 2);
    if (!match || ![1201, 3601].includes(size)) throw new Error(`Archivo HGT inválido: ${file.name}`);
    const [, ns, lat, ew, lon] = match;
    const key = `${Number(lat) * (ns.toUpperCase() === 'S' ? -1 : 1)},${Number(lon) * (ew.toUpperCase() === 'W' ? -1 : 1)}`;
    tiles.set(key, { size, data: new DataView(await file.arrayBuffer()) });
  }
  return (lat, lon) => {
    const south = Math.floor(lat);
    const west = Math.floor(lon);
    const tile = tiles.get(`${south},${west}`);
    if (!tile) return null;
    const row = Math.round((south + 1 - lat) * (tile.size - 1));
    const col = Math.round((lon - west) * (tile.size - 1));
    const height = tile.data.getInt16(2 * (row * tile.size + col), false);
    return height === -32768 ? null : height;
  };
}

function terrainObstruction(config, elevation, east, north, distance) {
  const start = elevation(config.lat, config.lon);
  const end = elevation(...project(config.lat, config.lon, east, north));
  if (start === null || end === null) return null;
  let maximum = -Infinity;
  const sections = Math.max(2, Math.ceil(distance / 90));
  for (let index = 1; index < sections; index++) {
    const fraction = index / sections;
    const height = elevation(...project(config.lat, config.lon, east * fraction, north * fraction));
    if (height === null) return null;
    const first = fraction * distance;
    const second = distance - first;
    const curvature = first * second / (2 * effectiveEarth);
    const line = (start + config.rh) * (1 - fraction) + (end + config.uh) * fraction;
    const obstruction = (height + curvature - line) * Math.sqrt(2 * distance / (first * second));
    maximum = Math.max(maximum, obstruction);
  }
  return maximum;
}

function freeSpaceLoss(frequency, distance) {
  return 32.44 + 20 * Math.log10(frequency) + 20 * Math.log10(distance / 1000);
}

function diffractionLoss(frequency, obstruction) {
  const v = obstruction * Math.sqrt(frequency / 299.792458);
  if (v <= -0.78) return 0;
  return 6.9 + 20 * Math.log10(Math.hypot(v - 0.1, 1) + v - 0.1);
}

export function linkMargins(config, elevation, east, north) {
  const distance = Math.max(10, Math.hypot(east, north));
  const obstruction = elevation ? terrainObstruction(config, elevation, east, north, distance) : -Infinity;
  if (obstruction === null) return { up: null, down: null, both: null };
  const gain = config.rg + config.ug;
  const freeUp = freeSpaceLoss(config.up, distance);
  const freeDown = freeSpaceLoss(config.down, distance);
  const diffractionUp = diffractionLoss(config.up, obstruction);
  const diffractionDown = diffractionLoss(config.down, obstruction);
  const up = 30 + 10 * Math.log10(config.upower) + gain - freeUp - diffractionUp - config.rs;
  const down = 30 + 10 * Math.log10(config.rp) + gain - freeDown - diffractionDown - config.us;
  return { up, down, both: Math.min(up, down), freeUp, freeDown, diffractionUp, diffractionDown };
}
