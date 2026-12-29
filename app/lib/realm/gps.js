import { haversineMeters, interpolateLine } from "./geo.js";

export const GPS_DEFAULTS = {
  maxAccuracy: 35, // metres
  minDistance: 12, // metres between accepted fixes
  maxSpeedKmh: 140,
  interpolateStepMeters: 25,
  warmupFixes: 1, // 2 = ignore the first good fix while GPS settles
  gpsPreferenceMs: 60_000, // ignore network fixes this long after a GPS fix
};

// Pure, stateful filter shared by the UI, the simulator and (mirrored by) the
// native service. feed() returns only the new segment to reveal, so callers can
// apply fixes incrementally.
export function createGpsFilter(options = {}) {
  const opts = { ...GPS_DEFAULTS, ...options };
  let last = null;
  let pending = [];
  let distanceMeters = 0;
  let lastGpsAt = -Infinity;

  const reject = (reason, extra = {}) => ({
    status: "rejected",
    reason,
    points: [],
    distanceMeters: 0,
    ...extra,
  });

  function accept(point, segmentDistance, reason) {
    last = point;
    distanceMeters += segmentDistance;
    return {
      status: "accepted",
      reason,
      points: [point],
      distanceMeters: segmentDistance,
      speedKmh: 0,
    };
  }

  function feed(fix) {
    if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lng)) {
      return reject("invalid");
    }
    if (fix.isMock) return reject("mock");
    if (!Number.isFinite(fix.accuracy) || fix.accuracy > opts.maxAccuracy) {
      return reject("accuracy", { accuracy: fix.accuracy });
    }

    const timestamp = Number.isFinite(fix.timestamp) ? fix.timestamp : Date.now();
    const point = {
      lng: fix.lng,
      lat: fix.lat,
      timestamp,
      accuracy: fix.accuracy,
      provider: fix.provider ?? null,
    };

    // Prefer GPS: a coarse network fix can jump tens of metres indoors, which
    // both inflates distance and reveals fog through walls. Network is only a
    // fallback once GPS has gone quiet.
    if (point.provider === "gps") lastGpsAt = timestamp;
    if (
      point.provider === "network" &&
      timestamp - lastGpsAt < opts.gpsPreferenceMs
    ) {
      return reject("coarse");
    }

    if (!last) {
      pending.push(point);
      if (pending.length < opts.warmupFixes) {
        return { ...reject("warmup"), status: "waiting" };
      }
      if (pending.length === 1) {
        const first = pending[0];
        pending = [];
        return accept(first, 0, "first");
      }
      last = pending[0];
      pending = [];
    }

    // Switching from the network baseline to GPS is not movement; don't charge
    // the jump between the two providers to the player.
    if (last.provider === "network" && point.provider === "gps") {
      return accept(point, 0, "provider-switch");
    }

    const dt = (point.timestamp - last.timestamp) / 1000;
    if (!(dt > 0)) return reject("time");

    const distance = haversineMeters(last, point);
    const speedKmh = (distance / dt) * 3.6;
    if (speedKmh > opts.maxSpeedKmh) {
      return reject("speed", { speedKmh, distanceMeters: distance });
    }
    // A fix's own accuracy is its noise radius: anything smaller can be GPS
    // drift while standing still. Distances are measured from the last accepted
    // fix, so real walking is still counted in full.
    const minMove = Math.max(opts.minDistance, Math.max(0, point.accuracy));
    if (distance < minMove) {
      return reject("stationary", { distanceMeters: distance });
    }

    const line = interpolateLine(last, point, opts.interpolateStepMeters);
    last = point;
    distanceMeters += distance;
    return {
      status: "accepted",
      reason: "moved",
      points: line.slice(1),
      distanceMeters: distance,
      speedKmh,
    };
  }

  function reset() {
    last = null;
    pending = [];
    distanceMeters = 0;
    lastGpsAt = -Infinity;
  }

  return {
    feed,
    reset,
    get last() {
      return last ? { ...last } : null;
    },
    get distanceMeters() {
      return distanceMeters;
    },
    options: opts,
  };
}
