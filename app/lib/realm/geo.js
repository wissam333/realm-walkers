const EARTH_RADIUS_M = 6371008.8;
const EARTH_CIRCUMFERENCE_M = 2 * Math.PI * EARTH_RADIUS_M;
const MAX_LAT = 85.05112878;
const RAD = Math.PI / 180;

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function normalizeLng(lng) {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

export function haversineMeters(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const lat1 = a.lat * RAD;
  const lat2 = b.lat * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Compass bearing from `a` to `b`, degrees clockwise from north.
export function bearingDegrees(a, b) {
  const lat1 = a.lat * RAD;
  const lat2 = b.lat * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

// Returns points from `a` to `b` inclusive, spaced at most `stepMeters` apart.
export function interpolateLine(a, b, stepMeters = 25) {
  const total = haversineMeters(a, b);
  const steps = Math.max(1, Math.ceil(total / Math.max(1, stepMeters)));
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    points.push({
      lng: a.lng + (b.lng - a.lng) * t,
      lat: a.lat + (b.lat - a.lat) * t,
    });
  }
  return points;
}

export function metersPerCell(lat, z) {
  const cos = Math.cos(clamp(lat, -MAX_LAT, MAX_LAT) * RAD);
  return (EARTH_CIRCUMFERENCE_M * cos) / 2 ** z;
}

export { EARTH_RADIUS_M, EARTH_CIRCUMFERENCE_M, MAX_LAT };
