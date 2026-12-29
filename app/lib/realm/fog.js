import { CHUNK_CELLS, cellKey, chunkBounds, chunkOfCell } from "./grid.js";

// One z14 chunk holds a 64×64 block of z20 reveal cells. The mask marks which
// local cells are revealed; the renderer draws it with `destination-out` to
// punch holes in the fog.
export function buildChunkMask(cells, cx, cy) {
  const mask = new Uint8Array(CHUNK_CELLS * CHUNK_CELLS);
  const originX = cx * CHUNK_CELLS;
  const originY = cy * CHUNK_CELLS;
  for (const cell of cells) {
    const lx = cell.x - originX;
    const ly = cell.y - originY;
    if (lx >= 0 && lx < CHUNK_CELLS && ly >= 0 && ly < CHUNK_CELLS) {
      mask[ly * CHUNK_CELLS + lx] = 1;
    }
  }
  return mask;
}

const chunkIntersects = (bounds, mapBounds) =>
  !(
    bounds.east < mapBounds.getWest() ||
    bounds.west > mapBounds.getEast() ||
    bounds.south > mapBounds.getNorth() ||
    bounds.north < mapBounds.getSouth()
  );

// Each reveal cell is a soft puff wider than one cell. The chunk canvas is
// padded so a puff on the chunk border is not sliced off, which is what used to
// leave faint straight edges around explored areas.
export const CHUNK_PAD = 3;
const CHUNK_SIZE = CHUNK_CELLS + CHUNK_PAD * 2;

export const FOG_TILE_SIZE = 512;

// Wrap the tile origin so a pattern anchored to a world point still starts
// inside the texture.
export function wrapTextureOffset(value, size = FOG_TILE_SIZE) {
  return ((value % size) + size) % size;
}

// Seamless warm parchment tile for unexplored areas: muted paper + faint grain
// so hidden terrain reads like a faded sepia ink sketch, not a blank sheet.
function makeCloudTexture(size = FOG_TILE_SIZE) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#efe6d2";
  ctx.fillRect(0, 0, size, size);

  // Fixed seed so the fog looks identical on every launch.
  let seed = 0x9e3779b9;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 60; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const radius = 35 + random() * 95;
    const shade = random() < 0.55 ? "244,236,214" : "214,200,174";
    const alpha = 0.06 + random() * 0.1;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const gradient = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, radius);
        gradient.addColorStop(0, `rgba(${shade},${alpha})`);
        gradient.addColorStop(1, `rgba(${shade},0)`);
        ctx.fillStyle = gradient;
        ctx.fillRect(x + ox - radius, y + oy - radius, radius * 2, radius * 2);
      }
    }
  }

  for (let i = 0; i < 2600; i += 1) {
    ctx.fillStyle = random() < 0.5 ? "rgba(120,100,70,0.05)" : "rgba(255,250,235,0.06)";
    ctx.fillRect(random() * size, random() * size, 1, 1);
  }
  return canvas;
}

// Screen-space fog overlay. Revealed chunks are cached as 64×64 alpha masks and
// blitted into the map projection, so cost depends on visible chunks, not on
// the number of revealed cells.
export class FogRenderer {
  constructor(canvas, map, { fogColor = "rgba(247, 244, 236, 0.98)" } = {}) {
    this.canvas = canvas;
    this.map = map;
    this.ctx = canvas.getContext("2d");
    this.fogColor = fogColor;
    this.fogTexture =
      typeof document === "undefined" ? null : makeCloudTexture();
    this.fogPattern = this.fogTexture
      ? this.ctx.createPattern(this.fogTexture, "repeat")
      : null;
    // Cloud tile follows this world point, so fog pans with the terrain
    // instead of sliding under it.
    this.anchor = map.getCenter();
    this.chunks = new Map();
    this.seen = new Set();
    this.player = null;
    this.heading = null;
    this.capsules = [];
    this.capsuleLabel = "";
    this.frame = 0;
    this.resize = this.resize.bind(this);
    this.schedule = this.schedule.bind(this);
    this.draw = this.draw.bind(this);

    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(canvas);
    // Draw inside MapLibre's render frame so the fog and the reveal holes use
    // the same camera as the map that frame.
    map.on("render", this.draw);
    map.on("resize", this.resize);
    this.resize();
  }

  resize() {
    const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.schedule();
  }

  schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  syncCells(cells) {
    for (const cell of cells) {
      const key = cellKey(cell.x, cell.y);
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      this.paintCell(cell.x, cell.y);
    }
    this.schedule();
  }

  paintCell(x, y) {
    const { cx, cy } = chunkOfCell(x, y);
    const key = `${cx}:${cy}`;
    let chunk = this.chunks.get(key);
    if (!chunk) {
      const canvas = document.createElement("canvas");
      canvas.width = CHUNK_SIZE;
      canvas.height = CHUNK_SIZE;
      chunk = { cx, cy, canvas, ctx: canvas.getContext("2d") };
      this.chunks.set(key, chunk);
    }
    // A soft-edged puff per cell instead of a hard square: overlapping puffs
    // melt into each other, so the explored path fades into the fog.
    const lx = x - cx * CHUNK_CELLS + 0.5 + CHUNK_PAD;
    const ly = y - cy * CHUNK_CELLS + 0.5 + CHUNK_PAD;
    const radius = 1.8;
    const gradient = chunk.ctx.createRadialGradient(lx, ly, 0, lx, ly, radius);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.55, "rgba(255,255,255,0.85)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    chunk.ctx.fillStyle = gradient;
    chunk.ctx.fillRect(lx - radius, ly - radius, radius * 2, radius * 2);
  }

  setPlayer(point) {
    this.player = point ? { lng: point.lng, lat: point.lat } : null;
    this.schedule();
  }

  // Device compass heading, degrees clockwise from north.
  setHeading(degrees) {
    this.heading = Number.isFinite(degrees) ? degrees : null;
    this.schedule();
  }

  // Capsules are personal markers, so they are drawn above the fog (like the
  // player dot) instead of as map layers that other labels can hide.
  setCapsules(capsules, label = "") {
    this.capsules = (capsules ?? []).map((capsule) => ({
      lng: capsule.lng,
      lat: capsule.lat,
    }));
    this.capsuleLabel = label;
    this.schedule();
  }

  draw() {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height || !this.map) return;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, width, height);
    // Warm parchment veil: faintly reveals linework beneath, like a faded sketch.
    ctx.globalAlpha = 0.94;
    if (this.fogPattern && this.anchor) {
      const origin = this.map.project(this.anchor);
      const ox = wrapTextureOffset(origin.x);
      const oy = wrapTextureOffset(origin.y);
      ctx.save();
      ctx.translate(ox, oy);
      ctx.fillStyle = this.fogPattern;
      ctx.fillRect(-ox, -oy, width, height);
      ctx.restore();
    } else {
      ctx.fillStyle = this.fogColor;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.globalAlpha = 1;

    const bounds = this.map.getBounds();
    ctx.globalCompositeOperation = "destination-out";
    ctx.imageSmoothingEnabled = true;
    for (const chunk of this.chunks.values()) {
      const b = chunkBounds(chunk.cx, chunk.cy);
      if (!chunkIntersects(b, bounds)) continue;
      const nw = this.map.project([b.west, b.north]);
      const se = this.map.project([b.east, b.south]);
      const dw = se.x - nw.x;
      const dh = se.y - nw.y;
      if (dw <= 0 || dh <= 0) continue;
      // At wide zoom a reveal chunk is a subpixel hole; drawing hundreds of
      // them costs frames and shows nothing.
      if (dw < 2 || dh < 2) continue;
      if (nw.x > width || se.x < 0 || nw.y > height || se.y < 0) continue;
      // Expand by the same pad baked into the chunk texture, so border puffs
      // are blitted whole instead of clipped into a rectangle.
      const padX = ((se.x - nw.x) / CHUNK_CELLS) * CHUNK_PAD;
      const padY = ((se.y - nw.y) / CHUNK_CELLS) * CHUNK_PAD;
      ctx.drawImage(
        chunk.canvas,
        nw.x - padX,
        nw.y - padY,
        dw + padX * 2,
        dh + padY * 2,
      );
    }
    ctx.globalCompositeOperation = "source-over";


    for (const capsule of this.capsules) {
      const c = this.map.project([capsule.lng, capsule.lat]);
      if (c.x < -80 || c.y < -80 || c.x > width + 80 || c.y > height + 80) {
        continue;
      }
      // Camera badge: white plate, camera body and lens. The plate is wider
      // than the player dot, so standing on a capsule still shows both.
      ctx.beginPath();
      ctx.arc(c.x, c.y, 12, 0, Math.PI * 2);
      ctx.fillStyle = "#f7f3e8";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#b5533a";
      ctx.stroke();
      ctx.fillStyle = "#b5533a";
      ctx.fillRect(c.x - 7, c.y - 2.5, 14, 8.5);
      ctx.fillRect(c.x - 2.5, c.y - 5, 5, 2.5);
      ctx.beginPath();
      ctx.arc(c.x, c.y + 1.75, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = "#f7f3e8";
      ctx.fill();
      if (this.capsuleLabel && this.map.getZoom() >= 13) {
        ctx.font = "600 11px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#f7f3e8";
        ctx.strokeText(this.capsuleLabel, c.x, c.y + 16);
        ctx.fillStyle = "#7a2f2a";
        ctx.fillText(this.capsuleLabel, c.x, c.y + 16);
      }
    }

    if (this.player) {
      const p = this.map.project([this.player.lng, this.player.lat]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 16, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(47, 93, 67, 0.16)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = "#2f5d43";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#f7f3e8";
      ctx.stroke();
      if (this.heading != null) {
        // Direction wedge on the dot, like a maps location arrow.
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((this.heading * Math.PI) / 180);
        ctx.beginPath();
        ctx.moveTo(0, -17);
        ctx.lineTo(5.5, -6.5);
        ctx.lineTo(-5.5, -6.5);
        ctx.closePath();
        ctx.fillStyle = "#2f5d43";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#f7f3e8";
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  destroy() {
    this.observer?.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.map?.off("render", this.draw);
    this.map?.off("resize", this.resize);
    this.chunks.clear();
    this.seen.clear();
  }
}
