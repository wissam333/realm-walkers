import { resolveStamp } from "./map-assets.js";
import {
  BASE_ZOOM,
  MAX_STAMP_PX,
  sizeAtZoom,
  stampAlpha,
} from "./stamp-geometry.js";

// Stamp kinds are resolved elsewhere; this module only lays them out in screen
// space and paints them, so it knows nothing about gameplay.

export function layoutStamps(
  stamps,
  project,
  { width, height, zoom, margin = 80, baseZoom = BASE_ZOOM } = {},
) {
  const laid = [];
  for (const stamp of stamps) {
    if (stamp.minZoom != null && zoom < stamp.minZoom) continue;
    const alpha = stampAlpha(stamp.sprite, zoom, stamp.minZoom);
    if (!(alpha > 0)) continue;
    const { x, y } = project(stamp);
    if (
      x < -margin ||
      y < -margin ||
      x > width + margin ||
      y > height + margin
    ) {
      continue;
    }
    laid.push({
      stamp,
      x,
      y,
      size: Math.min(
        stamp.maxPx ?? MAX_STAMP_PX,
        Math.max(
          sizeAtZoom(stamp.basePx, zoom, baseZoom, stamp.lat),
          stamp.minPx ?? 0,
        ),
      ),
      alpha,
    });
  }
  // Painter's order: northern stamps first, so southern art covers them.
  laid.sort((a, b) => b.stamp.lat - a.stamp.lat);
  return laid;
}

// Soft diffused base-only contact shadow (NW light -> shadow south-east of base).
function makeShadowSprite(size = 64) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const cx = size * 0.56;
  const cy = size * 0.58;
  const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.48);
  gradient.addColorStop(0, "rgba(52, 40, 24, 0.22)");
  gradient.addColorStop(0.45, "rgba(52, 40, 24, 0.1)");
  gradient.addColorStop(1, "rgba(52, 40, 24, 0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

// Warm the art toward parchment (subtle) and soften its rim once per image.
function prepareImage(image) {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) return image;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = "multiply";
  if (ctx.globalCompositeOperation === "multiply") {
    // ~12% terrain-tint, clipped to sprite alpha for color harmony.
    ctx.fillStyle = "rgba(238, 228, 202, 0.88)";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.globalCompositeOperation = "destination-in";
  ctx.filter = "blur(1.1px)";
  ctx.drawImage(image, 0, 0);
  ctx.filter = "none";
  ctx.globalCompositeOperation = "source-over";
  return canvas;
}

// Screen-space stamp layer, modelled on FogRenderer: DPR-aware canvas above the
// map and below the fog, no pointer events of its own.
export class StampRenderer {
  constructor(canvas, map, { baseZoom = BASE_ZOOM } = {}) {
    this.canvas = canvas;
    this.map = map;
    this.baseZoom = baseZoom;
    this.ctx = canvas.getContext("2d");
    this.stamps = [];
    this.images = new Map();
    this.shadow = typeof document === "undefined" ? null : makeShadowSprite();
    this.shadowDx = 0.06;
    this.shadowDy = 0.01;
    this.shadowScale = 1;
    this.warned = new Set();
    this.frame = 0;
    this.resize = this.resize.bind(this);
    this.schedule = this.schedule.bind(this);
    this.redraw = this.redraw.bind(this);

    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(canvas);
    // Redraw inside MapLibre's own frame: projecting after a `move` event can
    // trail the camera by one frame, which reads as sliding stamps.
    map.on("render", this.redraw);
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
    this.frame = requestAnimationFrame(this.redraw);
  }

  redraw() {
    this.frame = 0;
    this.draw();
  }

  setStamps(stamps) {
    this.stamps = stamps.map((stamp) => ({
      ...stamp,
      url: resolveStamp(stamp.sprite),
    }));
    for (const { url } of this.stamps) this.ensureImage(url);
    this.schedule();
  }

  // Sun-driven contact shadow: offset + length change with time of day.
  setShadow({ dx = 0.06, dy = 0.01, scale = 1 } = {}) {
    this.shadowDx = dx;
    this.shadowDy = dy;
    this.shadowScale = scale;
    this.schedule();
  }

  ensureImage(url) {
    if (this.images.has(url) || this.warned.has(url)) return;
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      this.images.set(url, prepareImage(image));
      this.schedule();
    };
    image.onerror = () => {
      // Edge-tree sprites may have no art file; procedural fallback draws them.
      if (/tree_single|trees_cluster/.test(url)) return;
      if (this.warned.has(url)) return;
      this.warned.add(url);
      console.warn("Stamp image missing", url);
    };
    image.src = url;
  }

  draw() {
    if (!this.map) return;
    const ctx = this.ctx;
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    ctx.clearRect(0, 0, width, height);
    const laid = layoutStamps(
      this.stamps,
      (stamp) => this.map.project([stamp.lng, stamp.lat]),
      { width, height, zoom: this.map.getZoom(), baseZoom: this.baseZoom },
    );
    for (const item of laid) this.paint(item);
  }

  paint({ stamp, x, y, size, alpha }) {
    const ctx = this.ctx;
    const image = this.images.get(stamp.url);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (!image) {
      // Procedural fallback (also used for edge tree stamps when no art file).
      if (String(stamp.sprite || "").startsWith("tree")) {
        this.paintTree(x, y, size, stamp);
      } else {
        ctx.fillStyle = "#4a3c28";
        ctx.beginPath();
        ctx.arc(x, y - size * 0.1, Math.max(3, size * 0.12), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }
    const ax = stamp.anchorX ?? 0.5;
    const ay = stamp.anchorY ?? 0.9;
    if (this.shadow && !stamp.noShadow) {
      // Base-only contact shadow, offset/length driven by the sun angle.
      const w = size * 0.82 * this.shadowScale;
      const h = w * 0.28;
      ctx.save();
      ctx.translate(x + size * this.shadowDx, y + size * this.shadowDy);
      ctx.rotate(Math.atan2(this.shadowDy, this.shadowDx || 0.0001));
      ctx.drawImage(this.shadow, -w / 2, -h / 2, w, h);
      ctx.restore();
    }
    ctx.translate(x, y);
    if (stamp.rotation) ctx.rotate(stamp.rotation);
    if (stamp.flip) ctx.scale(-1, 1);
    ctx.drawImage(image, -size * ax, -size * ay, size, size);
    ctx.restore();
  }

  paintTree(x, y, size, stamp) {
    // Small hand-drawn-feel tree marker; keeps edge breakup working without assets.
    const ctx = this.ctx;
    const h = size * 0.9;
    const w = size * 0.7;
    const lean = ((Math.abs(Math.sin((stamp.seed ?? 1) * 12.9898)) - 0.5) * w) * 0.08;
    ctx.translate(x + lean, y);
    if (stamp.flip) ctx.scale(-1, 1);
    ctx.fillStyle = "#6b4f2a";
    ctx.fillRect(-w * 0.06, -h * 0.22, w * 0.12, h * 0.24);
    ctx.fillStyle = stamp.tint || "#6f8f57";
    ctx.beginPath();
    ctx.ellipse(0, -h * 0.45, w * 0.34, h * 0.28, 0, 0, Math.PI * 2);
    ctx.ellipse(-w * 0.16, -h * 0.32, w * 0.26, h * 0.2, -0.2, 0, Math.PI * 2);
    ctx.ellipse(w * 0.16, -h * 0.32, w * 0.24, h * 0.2, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(58,72,40,0.25)";
    ctx.lineWidth = Math.max(0.6, size * 0.03);
    ctx.stroke();
  }

  hitTest(point, kinds, radiusPx = 24) {
    if (!this.map) return null;
    const laid = layoutStamps(
      this.stamps,
      (stamp) => this.map.project([stamp.lng, stamp.lat]),
      {
        width: this.canvas.clientWidth || 1,
        height: this.canvas.clientHeight || 1,
        zoom: this.map.getZoom(),
        baseZoom: this.baseZoom,
      },
    );
    let best = null;
    let bestDistance = Infinity;
    for (const item of laid) {
      if (!kinds.includes(item.stamp.kind)) continue;
      const centreY = item.y - item.size * 0.4;
      const distance = Math.hypot(point.x - item.x, point.y - centreY);
      if (
        distance < bestDistance &&
        distance <= Math.max(radiusPx, item.size / 2)
      ) {
        bestDistance = distance;
        best = item.stamp;
      }
    }
    return best;
  }

  destroy() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.observer?.disconnect();
    this.map?.off("render", this.redraw);
    this.map?.off("resize", this.resize);
    this.map = null;
  }
}
