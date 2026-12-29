// Ambient map life: birds, settlement glints, weather and time-of-day grading.
// All drawing is throttled and viewport-culled so it stays light on mobile
// GPUs; no image assets are required.

const AMBIENT_FPS = 22;
const FRAME_MS = 1000 / AMBIENT_FPS;

// Deterministic hash so effects stay put across frames and pans.
function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function ambientPhase(hour) {
  if (hour >= 5 && hour < 8) return "dawn";
  if (hour >= 8 && hour < 17) return "day";
  if (hour >= 17 && hour < 20) return "dusk";
  return "night";
}

export function sunShadow(hour) {
  // Sun rises east (shadow west), peaks south (short shadow), sets west
  // (shadow east). Length grows near dawn/dusk.
  const t = Math.min(1, Math.max(0, (hour - 6) / 12));
  const angle = Math.PI * t;
  const length = 0.55 + 0.9 * Math.abs(Math.cos(angle));
  return {
    dx: -Math.cos(angle) * length * 0.72,
    dy: -Math.sin(angle) * length * 0.55 + 0.35,
    scale: length,
  };
}

export const AMBIENT_STYLES = {
  dawn: {
    tint: "rgba(255, 183, 120, 0.10)",
    sky: "rgba(255, 196, 140, 0.08)",
    glow: "rgba(255, 178, 100, 0.16)",
  },
  day: {
    tint: "rgba(255, 255, 255, 0)",
    sky: "rgba(255, 255, 255, 0)",
    glow: "rgba(255, 255, 255, 0)",
  },
  dusk: {
    tint: "rgba(255, 140, 84, 0.11)",
    sky: "rgba(190, 110, 80, 0.10)",
    glow: "rgba(255, 160, 90, 0.16)",
  },
  night: {
    tint: "rgba(8, 16, 40, 0.50)",
    sky: "rgba(18, 30, 68, 0.42)",
    glow: "rgba(255, 190, 110, 0.22)",
  },
};

export class AmbientRenderer {
  constructor(canvas, map, { getStamps = () => [], getPlayer = () => null } = {}) {
    this.canvas = canvas;
    this.map = map;
    this.ctx = canvas.getContext("2d");
    this.getStamps = getStamps;
    this.getPlayer = getPlayer;
    this.phase = ambientPhase(new Date().getHours());
    this.weather = "clear";
    this.time = 0;
    this.last = 0;
    this.frame = 0;
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this._birds = null;
    this._life = null;
    this._seedStampCount = 0;
    this._seedDirty = true;
    this._lifeCheckAt = 0;
    this._mistGradient = null;
    this._onVisibility = () => {
      if (document.hidden) this.stop();
      else this.start();
    };
    this._onIdle = () => { this._seedDirty = true; };
    this.resize = this.resize.bind(this);
    this.tick = this.tick.bind(this);
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(canvas);
    document.addEventListener("visibilitychange", this._onVisibility);
    map.on("idle", this._onIdle);
    this.resize();
    this.start();
  }

  setPhase(phase) {
    if (phase && AMBIENT_STYLES[phase]) this.phase = phase;
  }

  setWeather(weather) {
    this.weather = weather || "clear";
  }

  resize() {
    this.dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    this.width = this.canvas.clientWidth || 1;
    this.height = this.canvas.clientHeight || 1;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this._mistGradient = null;
  }

  start() {
    if (this.frame) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  stop() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  tick(now) {
    this.frame = 0;
    if (document.hidden) return;
    if (!this.last) this.last = now;
    if (now - this.last < FRAME_MS) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    this.time += (now - this.last) / 1000;
    this.last = now;
    this.draw();
    this.frame = requestAnimationFrame(this.tick);
  }

  _forestFeatures() {
    if (!this.map?.isStyleLoaded?.()) return [];
    try {
      return this.map.queryRenderedFeatures({ layers: ["pack-forest-canopy"] });
    } catch {
      return [];
    }
  }

  _seed() {
    const stamps = this.getStamps() || [];
    if (this._birds && !this._seedDirty && this._seedStampCount === stamps.length) return;
    this._seedDirty = false;
    this._seedStampCount = stamps.length;
    const features = this._forestFeatures();
    const bounds = [];
    const coastBounds = [];
    const collect = (list, out) => {
      for (const f of list) {
        const g = f.geometry;
        if (!g || (g.type !== "Polygon" && g.type !== "MultiPolygon")) continue;
        const rings = g.type === "Polygon" ? g.coordinates : g.coordinates.flat();
        for (const ring of rings) {
          if (!ring || ring.length < 4) continue;
          let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
          for (const p of ring) {
            if (p[0] < minLng) minLng = p[0];
            if (p[0] > maxLng) maxLng = p[0];
            if (p[1] < minLat) minLat = p[1];
            if (p[1] > maxLat) maxLat = p[1];
          }
          if (Number.isFinite(minLng) && maxLng > minLng && maxLat > minLat) {
            out.push({ minLng, maxLng, minLat, maxLat });
          }
        }
      }
    };
    collect(features, bounds);
    try {
      collect(
        this.map.queryRenderedFeatures({ layers: ["pack-water"] }),
        coastBounds,
      );
    } catch {
      // Water layer may not be ready yet; forests still carry birds.
    }
    const birdBounds = bounds.concat(coastBounds);
    // Bird flocks glide over forests/coast/discovered zones; cull by viewport.
    this._birds = [];
    const flockCount = 2;
    for (let f = 0; f < flockCount; f += 1) {
      const b = birdBounds[Math.floor(hash(f * 29.3 + 4) * birdBounds.length)];
      const base = b || { minLng: 35.9, maxLng: 36.05, minLat: 34.78, maxLat: 34.86 };
      const count = 3 + Math.floor(hash(f * 31.7) * 4);
      const cx = base.minLng + hash(f * 37.1 + 3) * (base.maxLng - base.minLng);
      const cy = base.minLat + hash(f * 41.3 + 5) * (base.maxLat - base.minLat);
      const flock = [];
      for (let i = 0; i < count; i += 1) {
        flock.push({
          lng: cx + (hash(f * 47.1 + i * 3.3) - 0.5) * 0.004,
          lat: cy + (hash(f * 53.7 + i * 5.1) - 0.5) * 0.003,
          phase: hash(f * 59.1 + i * 7.7) * Math.PI * 2,
        });
      }
      this._birds.push(flock);
    }
    this._life = null;
  }

  _lifeTarget() {
    const stamps = this.getStamps() || [];
    const player = this.getPlayer();
    if (!player) return null;
    // Only the nearest settlement / owned building gets life, never all cities.
    let best = null;
    let bestD = Infinity;
    for (const s of stamps) {
      if (s.kind !== "settlement" && s.kind !== "outpost" && s.kind !== "tower" && s.kind !== "castle") continue;
      const dx = s.lng - player.lng;
      const dy = s.lat - player.lat;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  _ensureLife(now) {
    if (now - this._lifeCheckAt < 1200) return this._life;
    this._lifeCheckAt = now;
    const target = this._lifeTarget();
    if (!target) { this._life = null; return null; }
    if (this._life && this._life.key === `${target.lng.toFixed(4)},${target.lat.toFixed(4)}`) {
      return this._life;
    }
    const dots = [];
    for (let i = 0; i < 6; i += 1) {
      dots.push({
        lng: target.lng + (hash(i * 61.1 + 3) - 0.5) * 0.0016,
        lat: target.lat + (hash(i * 67.3 + 5) - 0.5) * 0.0012,
        phase: hash(i * 71.9) * Math.PI * 2,
        radius: 0.0009 + hash(i * 73.7) * 0.0009,
        speed: 0.35 + hash(i * 79.1) * 0.45,
      });
    }
    this._life = { key: `${target.lng.toFixed(4)},${target.lat.toFixed(4)}`, lng: target.lng, lat: target.lat, dots };
    return this._life;
  }

  draw() {
    const ctx = this.ctx;
    const width = this.width;
    const height = this.height;
    ctx.clearRect(0, 0, width, height);
    if (!this.map) return;
    const zoom = this.map.getZoom();
    const bright = this.phase !== "night";
    const t = this.time;

    this._seed();
    if (!this._birds) return;

    // Birds over forests/coasts at close-to-medium zoom.
    if (zoom >= 14 && this._birds && (bright || zoom >= 15)) {
      ctx.strokeStyle = bright ? "rgba(52, 46, 36, 0.55)" : "rgba(210, 218, 235, 0.45)";
      ctx.lineWidth = 1.2;
      for (const flock of this._birds) {
        for (const b of flock) {
          const lng = b.lng + Math.sin(t * 0.22 + b.phase) * 0.0016;
          const lat = b.lat + Math.cos(t * 0.18 + b.phase * 1.3) * 0.0011;
          const p = this.map.project([lng, lat]);
          if (p.x < -10 || p.y < -10 || p.x > width + 10 || p.y > height + 10) continue;
          const size = clamp(3 + (zoom - 14) * 0.7, 3, 6);
          const flap = Math.sin(t * 5 + b.phase) * 1.6;
          ctx.beginPath();
          ctx.moveTo(p.x - size, p.y + flap * 0.4);
          ctx.quadraticCurveTo(p.x - size * 0.45, p.y - size * 0.55, p.x, p.y);
          ctx.quadraticCurveTo(p.x + size * 0.45, p.y - size * 0.55, p.x + size, p.y + flap * 0.4);
          ctx.stroke();
        }
      }
    }

    // 3. Capped settlement life near player at close zoom.
    if (zoom >= 15) {
      const life = this._ensureLife(t);
      if (life) {
        const anchor = this.map.project([life.lng, life.lat]);
        const near = Math.hypot(anchor.x - width / 2, anchor.y - height / 2) < Math.max(width, height) * 0.75;
        if (near) {
          const scale = clamp(2 ** (zoom - 17), 0.35, 2.5);
          for (const d of life.dots) {
            const lng = d.lng + Math.cos(t * d.speed + d.phase) * d.radius;
            const lat = d.lat + Math.sin(t * d.speed * 0.9 + d.phase) * d.radius * 0.7;
            const p = this.map.project([lng, lat]);
            if (p.x < -10 || p.y < -10 || p.x > width + 10 || p.y > height + 10) continue;
            // Villager / cart dots.
            ctx.fillStyle = this.phase === "night" ? "rgba(255, 196, 110, 0.8)" : "rgba(126, 94, 60, 0.68)";
            ctx.beginPath();
            ctx.arc(p.x, p.y, clamp(1.1 * scale, 0.8, 2.4), 0, Math.PI * 2);
            ctx.fill();
            if (this.phase === "night") {
              // Subtle lantern glint.
              ctx.fillStyle = "rgba(255, 180, 90, 0.16)";
              ctx.beginPath();
              ctx.arc(p.x, p.y, clamp(4 * scale, 2.3, 7), 0, Math.PI * 2);
              ctx.fill();
            }
          }
          // Soft chimney smoke drifting up from the settlement anchor.
          if (zoom >= 16) {
            for (let i = 0; i < 3; i += 1) {
              const rise = ((t * 0.35 + i * 0.33) % 1);
              const sx = anchor.x + Math.sin(t * 0.6 + i) * 3;
              const sy = anchor.y - 12 - rise * 26;
              ctx.fillStyle = `rgba(238, 233, 222, ${0.12 * (1 - rise)})`;
              ctx.beginPath();
              ctx.arc(sx, sy, 3 + rise * 4, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
    }

    // 4. Weather overlay: light mist or light rain streaks, very low cost.
    if (this.weather === "mist") {
      if (!this._mistGradient) {
        this._mistGradient = ctx.createLinearGradient(0, 0, width, height);
        this._mistGradient.addColorStop(0, "rgba(245, 240, 228, 0.10)");
        this._mistGradient.addColorStop(0.5, "rgba(225, 230, 232, 0.14)");
        this._mistGradient.addColorStop(1, "rgba(248, 243, 230, 0.08)");
      }
      ctx.fillStyle = this._mistGradient;
      ctx.fillRect(0, 0, width, height);
    } else if (this.weather === "rain") {
      ctx.strokeStyle = "rgba(200, 215, 228, 0.22)";
      ctx.lineWidth = 1;
      const drops = 70;
      for (let i = 0; i < drops; i += 1) {
        const x = ((hash(i * 3.7) * width + t * 40) % (width + 20)) - 10;
        const y = ((hash(i * 7.9) * height + t * 190) % (height + 30)) - 15;
        const len = 7 + hash(i * 11.3) * 9;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - len * 0.22, y + len);
        ctx.stroke();
      }
    }
  }

  destroy() {
    this.stop();
    this.observer?.disconnect();
    this.map?.off("idle", this._onIdle);
    document.removeEventListener("visibilitychange", this._onVisibility);
  }
}
