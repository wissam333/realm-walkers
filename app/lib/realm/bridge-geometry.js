// Bridge stamp placement: the art spans horizontally, so the rotation maps its
// +x axis onto the road heading (east = 0, north = -PI/2 in canvas space).

const RAD = Math.PI / 180;

export function bridgeRotation(a, b) {
  if (!a || !b) return 0;
  const dLng = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * RAD);
  const dLat = b[1] - a[1];
  if (!dLng && !dLat) return 0;
  return Math.atan2(-dLat, dLng);
}

function segmentHit(a, b, c, d, scale) {
  const ax = a[0] * scale;
  const ay = a[1];
  const bx = b[0] * scale;
  const by = b[1];
  const cx = c[0] * scale;
  const cy = c[1];
  const dx = d[0] * scale;
  const dy = d[1];
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-14) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return t;
}

function pointInRing(lng, lat, ring, scale) {
  const px = lng * scale;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i][0] * scale;
    const yi = ring[i][1];
    const xj = ring[j][0] * scale;
    const yj = ring[j][1];
    if (
      yi > lat !== yj > lat &&
      px < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInPolygon(lng, lat, rings, scale) {
  if (!rings.length || !pointInRing(lng, lat, rings[0], scale)) return false;
  for (let i = 1; i < rings.length; i += 1) {
    if (pointInRing(lng, lat, rings[i], scale)) return false;
  }
  return true;
}

// Finds where a road line crosses the water layer and returns the crossing
// closest to the bridge segment's middle, with the road heading there.
// Without a water crossing the line is not a river bridge, so return null.
export function findBridgeCrossing(coords, waterLines = [], waterPolygons = []) {
  if (!coords || coords.length < 2) return null;
  let scale = 0;
  for (const p of coords) scale += Math.cos(p[1] * RAD);
  scale /= coords.length;

  const lengths = [];
  let total = 0;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const len = Math.hypot(
      (coords[i + 1][0] - coords[i][0]) * scale,
      coords[i + 1][1] - coords[i][1],
    );
    lengths.push(len);
    total += len;
  }
  if (!(total > 0)) return null;
  const mid = total / 2;
  let best = null;
  const add = (along, lng, lat, seg) => {
    const d = Math.abs(along - mid);
    if (!best || d < best.d) best = { d, lng, lat, seg };
  };

  let along = 0;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const a = coords[i];
    const b = coords[i + 1];
    const len = lengths[i];
    if (len > 0) {
      for (const line of waterLines) {
        for (let j = 0; j < line.length - 1; j += 1) {
          const t = segmentHit(a, b, line[j], line[j + 1], scale);
          if (t == null) continue;
          add(
            along + t * len,
            a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t,
            i,
          );
        }
      }
      for (const poly of waterPolygons) {
        const cuts = [0, 1];
        for (const ring of poly) {
          for (let j = 0; j < ring.length; j += 1) {
            const t = segmentHit(
              a,
              b,
              ring[j],
              ring[(j + 1) % ring.length],
              scale,
            );
            if (t != null) cuts.push(t);
          }
        }
        cuts.sort((x, y) => x - y);
        for (let k = 0; k < cuts.length - 1; k += 1) {
          if (cuts[k + 1] - cuts[k] < 1e-9) continue;
          const tm = (cuts[k] + cuts[k + 1]) / 2;
          const lng = a[0] + (b[0] - a[0]) * tm;
          const lat = a[1] + (b[1] - a[1]) * tm;
          if (pointInPolygon(lng, lat, poly, scale)) {
            add(along + tm * len, lng, lat, i);
          }
        }
      }
    }
    along += len;
  }
  if (!best) return null;
  return {
    lng: best.lng,
    lat: best.lat,
    rotation: bridgeRotation(coords[best.seg], coords[best.seg + 1]),
  };
}
