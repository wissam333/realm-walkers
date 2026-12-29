<template>
  <div class="map-page">
    <RealmMapView
      ref="mapRef"
      :cells="cells"
      :player="player"
      :discoveries="discoveries"
      :buildings="buildings"
      :mission="mission"
      :capsules="capsules"
      :heading="heading"
      :follow="follow"
      @update:follow="follow = $event"
      @pack="mapPack = $event"
      @discover="onDiscover"
      @capsule-click="openCapsuleGallery"
      @building-click="openBuilding"
    />

    <div class="hud">
      <div class="hud-top">
        <span class="pill status" :class="statusClass">
          <span class="dot" />
          {{ statusLabel }}
        </span>
        <span v-if="simulated && active" class="pill sim">
          {{ $t("map.simulated") }}
        </span>
        <span v-if="accuracy" class="pill soft">
          {{ $t("map.accuracy", { m: accuracy }) }}
        </span>
        <span class="pill soft">
          {{ mapPack?.installed ? $t("map.offline") : $t("map.parchment") }}
        </span>
        <span class="pill coins" :aria-label="$t('stats.coins')">
          <Icon name="mdi:circle-multiple-outline" size="13" />
          {{ formatNumber(coins, locale) }}
        </span>
        <span v-if="mission" class="pill mission">
          <Icon
            name="mdi:navigation"
            size="13"
            class="mission-arrow"
            :style="{ transform: `rotate(${missionBearing}deg)` }"
          />
          {{ $t("mission.label") }} · {{ missionTimeText }} ·
          {{ missionDistanceText }}
        </span>
        <button
          v-if="nearbyCapsules.length"
          type="button"
          class="pill capsule"
          @click="showCapsules = true"
        >
          <Icon name="mdi:image-lock-outline" size="14" />
          {{ $t("capsules.nearby", { count: nearbyCapsules.length }) }}
        </button>
      </div>

      <div class="hud-metrics">
        <div class="metric">
          <b>{{ distanceText }}</b>
          <span>{{ $t("stats.distance") }}</span>
        </div>
        <div class="metric">
          <b>{{ formatNumber(newCells, locale) }}</b>
          <span>{{ $t("stats.cells") }}</span>
        </div>
      </div>

      <p v-if="errorText" class="hud-error">{{ errorText }}</p>
      <p v-else-if="active && status === 'waiting'" class="hud-hint">
        {{ $t("map.waiting") }}
      </p>
      <p v-else-if="!active && bootError" class="hud-error">{{ bootError }}</p>
    </div>

    <div class="dock">
      <template v-if="!active">
        <SharedUiButtonBase
          size="lg"
          icon-left="mdi:walk"
          :loading="busy"
          @click="toggle"
        >
          {{ $t("map.start") }}
        </SharedUiButtonBase>
      </template>
      <template v-else>
        <button
          type="button"
          class="dock-icon"
          :aria-label="$t('build.action')"
          @click="openBuild"
        >
          <Icon name="mdi:hammer-wrench" size="22" />
        </button>
        <button
          type="button"
          class="dock-icon"
          :aria-label="$t('capsules.save')"
          @click="pickCapsulePhoto"
        >
          <Icon name="mdi:camera-plus-outline" size="22" />
        </button>
        <SharedUiButtonBase
          variant="outline"
          :icon-left="paused ? 'mdi:play' : 'mdi:pause'"
          @click="paused ? resume() : pause()"
        >
          {{ paused ? $t("map.resume") : $t("map.pause") }}
        </SharedUiButtonBase>
        <SharedUiButtonBase
          variant="error"
          icon-left="mdi:stop"
          :loading="busy"
          @click="toggle"
        >
          {{ $t("map.stop") }}
        </SharedUiButtonBase>
      </template>
    </div>

    <input
      ref="photoInput"
      class="photo-input"
      type="file"
      accept="image/*"
      capture="environment"
      @change="onCapsulePhoto"
    />

    <SharedUiDialogBottomSheet
      v-model="showCapsules"
      :title="$t('capsules.title')"
    >
      <p class="summary-sub">{{ $t("capsules.noteHint") }}</p>
      <p v-if="!capsules.length" class="summary-sub">
        {{ $t("capsules.empty") }}
      </p>
      <ul class="capsule-list">
        <li v-for="capsule in capsules" :key="capsule.id">
          <button
            v-if="isCapsuleNear(capsule)"
            type="button"
            class="capsule-shot"
            @click="openCapsulePhoto(capsule)"
          >
            <img
              :src="capsuleSrc(capsule)"
              :alt="$t('capsules.photoAlt')"
              loading="lazy"
            />
            <span>{{ formatDate(capsule.created_at, locale) }}</span>
          </button>
          <div v-else class="capsule-shot locked">
            <img
              class="capsule-blur"
              :src="capsuleSrc(capsule)"
              :alt="$t('capsules.photoAlt')"
              loading="lazy"
            />
            <Icon name="mdi:lock-outline" size="22" class="capsule-lock" />
            <span>{{ $t("capsules.locked") }}</span>
          </div>
        </li>
      </ul>
    </SharedUiDialogBottomSheet>

    <SharedUiDialogBottomSheet
      v-model="showBuild"
      :title="$t('build.title')"
    >
      <p class="summary-sub">{{ $t("build.hint") }}</p>
      <p v-if="!player" class="summary-sub">{{ $t("build.noFix") }}</p>
      <div v-else class="build-options">
        <button
          v-for="option in buildOptions"
          :key="option.tier"
          type="button"
          class="build-option"
          :disabled="!option.affordable || buildBusy"
          @click="buildHere(option.tier)"
        >
          <span class="build-tier">
            <Icon :name="option.icon" size="18" />
            {{ $t(`build.tier.${option.tier}`) }}
          </span>
          <span class="build-meta">
            {{ $t("build.cost", { coins: option.cost }) }} ·
            {{ $t("build.radius", { m: option.radiusM }) }}
          </span>
        </button>
      </div>
    </SharedUiDialogBottomSheet>

    <SharedUiDialogBottomSheet
      v-model="showBuilding"
      :title="$t('build.removeTitle')"
    >
      <p class="summary-sub">{{ $t("build.removeHint") }}</p>
      <template #actions>
        <SharedUiButtonBase
          variant="error"
          icon-left="mdi:delete-outline"
          @click="removeBuilding"
        >
          {{ $t("build.remove") }}
        </SharedUiButtonBase>
      </template>
    </SharedUiDialogBottomSheet>

    <SharedUiDialogBottomSheet
      v-model="showSummary"
      :title="$t('expedition.title')"
    >
      <p class="summary-sub">{{ $t("expedition.subtitle") }}</p>
      <div class="summary-grid">
        <div class="summary-cell">
          <b>{{ summaryDistance }}</b>
          <span>{{ $t("expedition.distance") }}</span>
        </div>
        <div class="summary-cell">
          <b>{{ formatNumber(sessionSummary?.newCells || 0, locale) }}</b>
          <span>{{ $t("expedition.newCells") }}</span>
        </div>
        <div class="summary-cell">
          <b>{{ formatNumber(sessionSummary?.newDiscoveries || 0, locale) }}</b>
          <span>{{ $t("expedition.discoveries") }}</span>
        </div>
      </div>
      <template #actions>
        <SharedUiButtonBase variant="outline" @click="endExpedition">
          {{ $t("expedition.end") }}
        </SharedUiButtonBase>
        <SharedUiButtonBase icon-left="mdi:walk" @click="keepWalking">
          {{ $t("expedition.keep") }}
        </SharedUiButtonBase>
      </template>
    </SharedUiDialogBottomSheet>
  </div>
</template>

<script setup>
import { Capacitor } from "@capacitor/core";
import { Fancybox } from "@fancyapps/ui/dist/fancybox/";
import "@fancyapps/ui/dist/fancybox/fancybox.css";
import { bearingDegrees, haversineMeters } from "../lib/realm/geo.js";
import {
  BUILDING_TIERS,
  TIER_ORDER,
} from "../lib/realm/buildings.js";

const MISSION_RADIUS_M = 30;
const CAPSULE_RADIUS_M = 30;

const { locale, t: $t } = useI18n();
const { $toast } = useNuxtApp();
const realm = useRealm();

const {
  active,
  paused,
  status,
  lastFix,
  distanceMeters,
  newCells,
  lastReveal,
  error: expeditionError,
  simulated,
  start,
  stop,
  pause,
  resume,
} = useExpedition();

const mapRef = ref(null);
const cells = ref([]);
const player = ref(null);
const heading = ref(null);
const follow = ref(true);
const mapPack = ref(null);
const mission = ref(null);
const missionNow = ref(Date.now());
const capsules = ref([]);
const showCapsules = ref(false);
const buildings = ref([]);
const showBuild = ref(false);
const buildBusy = ref(false);
const showBuilding = ref(false);
const selectedBuilding = ref(null);
const BUILD_ICONS = {
  outpost: "mdi:tent",
  tower: "mdi:chess-rook",
  castle: "mdi:castle",
};
const photoInput = ref(null);
const { discoveries, stats } = realm;
let missionBusy = false;
let completing = false;
let lastMissionTry = 0;
const bootError = ref("");
const busy = ref(false);
const showSummary = ref(false);
const sessionSummary = ref(null);

const statusLabel = computed(() => {
  if (!active.value) return $t("map.idle");
  if (paused.value) return $t("map.paused");
  if (status.value === "tracking") return $t("map.tracking");
  return $t("map.waiting");
});

const statusClass = computed(() => {
  if (!active.value) return "idle";
  if (paused.value) return "paused";
  if (status.value === "tracking") return "live";
  return "waiting";
});

const accuracy = computed(() =>
  lastFix.value?.accuracy ? Math.round(lastFix.value.accuracy) : null,
);

const distanceText = computed(() => {
  const meters = distanceMeters.value;
  if (meters < 1000) {
    return `${formatNumber(meters, locale.value, { maximumFractionDigits: 0 })} ${$t("units.m")}`;
  }
  return `${formatNumber(meters / 1000, locale.value, { maximumFractionDigits: 2 })} ${$t("units.km")}`;
});

const summaryDistance = computed(() => {
  const meters = sessionSummary.value?.distanceM ?? 0;
  if (meters < 1000) {
    return `${formatNumber(meters, locale.value, { maximumFractionDigits: 0 })} ${$t("units.m")}`;
  }
  return `${formatNumber(meters / 1000, locale.value, { maximumFractionDigits: 2 })} ${$t("units.km")}`;
});

const errorText = computed(() => {
  const key = expeditionError.value;
  if (!key) return "";
  return /^(errors|map)\./.test(key) ? $t(key) : key;
});

const missionRemaining = computed(() => {
  if (!mission.value?.expiresAt) return 0;
  return Math.max(
    0,
    Math.ceil((mission.value.expiresAt * 1000 - missionNow.value) / 1000),
  );
});

const missionTimeText = computed(() => {
  const seconds = missionRemaining.value;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
});

const missionDistance = computed(() =>
  mission.value && player.value
    ? haversineMeters(player.value, mission.value)
    : Infinity,
);

const missionDistanceText = computed(
  () => `${Math.round(missionDistance.value)} ${$t("units.m")}`,
);

const missionBearing = computed(() =>
  mission.value && player.value
    ? Math.round(bearingDegrees(player.value, mission.value))
    : 0,
);

const nearbyCapsules = computed(() =>
  capsules.value.filter(
    (capsule) =>
      player.value &&
      haversineMeters(player.value, capsule) <= CAPSULE_RADIUS_M,
  ),
);

const coins = computed(() => stats.value?.coins ?? 0);

const buildOptions = computed(() =>
  TIER_ORDER.map((tier) => ({
    tier,
    ...BUILDING_TIERS[tier],
    icon: BUILD_ICONS[tier],
    affordable: coins.value >= BUILDING_TIERS[tier].cost,
  })),
);

function openBuild() {
  if (!player.value) {
    $toast.error($t("build.noFix"));
    return;
  }
  showBuild.value = true;
}

function openBuilding(building) {
  selectedBuilding.value = building;
  showBuilding.value = true;
}

async function removeBuilding() {
  const site = selectedBuilding.value;
  if (!site) return;
  try {
    await realm.removeBuilding({ x: site.x, y: site.y });
    buildings.value = buildings.value.filter(
      (item) => item.x !== site.x || item.y !== site.y,
    );
    showBuilding.value = false;
    $toast.success($t("build.removed"));
  } catch {
    $toast.error($t("errors.generic"));
  }
}

async function buildHere(tier) {
  // Read the live fix at confirm time, so walking away after opening the
  // sheet can never place a building somewhere the player is not.
  const lng = player.value?.lng;
  const lat = player.value?.lat;
  if (buildBusy.value) return;
  buildBusy.value = true;
  try {
    const result = await realm.buildHere({
      tier,
      playerLng: lng,
      playerLat: lat,
    });
    if (!result.ok) {
      $toast.error($t(`build.reason.${result.reason}`));
      return;
    }
    buildings.value = [...buildings.value, result.building];
    if (result.reveal?.cells?.length)
      mapRef.value?.addCells(result.reveal.cells);
    await realm.refresh();
    $toast.success(
      $t("build.built", { tier: $t(`build.tier.${tier}`) }),
    );
    showBuild.value = false;
  } catch {
    $toast.error($t("errors.generic"));
  } finally {
    buildBusy.value = false;
  }
}

async function toggle() {
  if (busy.value) return;
  busy.value = true;
  try {
    if (active.value) {
      const summary = await stop();
      if (summary) {
        sessionSummary.value = summary;
        showSummary.value = true;
      }
    } else {
      await start();
      bootError.value = "";
      follow.value = true;
      if (simulated.value) $toast.info($t("map.simulated"));
    }
  } catch {
    $toast.error($t("errors.generic"));
  } finally {
    busy.value = false;
  }
}

async function keepWalking() {
  showSummary.value = false;
  await start();
}

function endExpedition() {
  showSummary.value = false;
}

async function onDiscover(found) {
  const existing = new Set(discoveries.value.map((d) => `${d.x}:${d.y}`));
  const fresh = found.filter((d) => !existing.has(`${d.x}:${d.y}`));
  if (!fresh.length) return;
  try {
    const result = await realm.recordDiscoveries(fresh);
    if (result.discoveries?.length) {
      const first = result.discoveries[0];
      $toast.success(
        $t("discoveries.foundToast", {
          name: first.name || $t(`landmark.${first.kind}`),
        }),
      );
    }
  } catch {
    // discovery write is best-effort; next moveend will retry unseen ones
  }
}

async function ensureMission() {
  if (mission.value || missionBusy || !active.value || !player.value) return;
  missionBusy = true;
  try {
    const target = mapRef.value?.pickMissionTarget(player.value);
    if (!target) return;
    mission.value = await realm.createMission(target);
    missionNow.value = Date.now();
  } catch {
    // Map or DB not ready yet; the ticker retries.
  } finally {
    missionBusy = false;
  }
}

async function finishMission() {
  if (!mission.value || completing) return;
  completing = true;
  const target = mission.value;
  mission.value = null;
  lastMissionTry = Date.now();
  try {
    // Reaching a signal clears a wide pocket of fog around it.
    const bonus = await realm.revealAt(target.lng, target.lat, Date.now(), 150);
    if (bonus.cells?.length) mapRef.value?.addCells(bonus.cells);
    const reward = await realm.completeMission(target.id);
    $toast.success($t("mission.found", { xp: reward.xp }));
  } catch {
    $toast.error($t("errors.generic"));
  } finally {
    completing = false;
  }
}

function capsuleSrc(capsule) {
  const path = capsule.photo_path ?? capsule.photoPath;
  return path ? Capacitor.convertFileSrc(path) : "";
}

function isCapsuleNear(capsule) {
  return Boolean(
    player.value &&
      haversineMeters(player.value, capsule) <= CAPSULE_RADIUS_M,
  );
}

function openCapsuleGallery() {
  showCapsules.value = true;
}

// Fancybox opens the photos that are actually viewable where the player
// stands; the rest stay blurred in the sheet.
function openCapsulePhoto(capsule) {
  const viewable = capsules.value.filter(isCapsuleNear);
  const index = viewable.findIndex((item) => item.id === capsule.id);
  if (index < 0) return;
  Fancybox.show(
    viewable.map((item) => ({
      src: capsuleSrc(item),
      caption: formatDate(item.created_at, locale.value),
    })),
    { startIndex: index },
  );
}

function pickCapsulePhoto() {
  photoInput.value?.click();
}

// Keep capsule photos small enough to live in app storage without bloat.
function downscaleImage(file, maxSize = 1280, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas
        .getContext("2d")
        .drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    image.onerror = (event) => {
      URL.revokeObjectURL(url);
      reject(event);
    };
    image.src = url;
  });
}

async function onCapsulePhoto(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file || !player.value) return;
  try {
    const dataUrl = await downscaleImage(file);
    const { Filesystem, Directory } = await import("@capacitor/filesystem");
    const { uri } = await Filesystem.writeFile({
      path: `capsules/${Date.now()}.jpg`,
      data: dataUrl.split(",")[1],
      directory: Directory.Data,
      recursive: true,
    });
    const row = await realm.addCapsule({
      lat: player.value.lat,
      lng: player.value.lng,
      photoPath: uri,
    });
    capsules.value = [
      { ...row, photo_path: row.photoPath ?? row.photo_path ?? uri },
      ...capsules.value,
    ];
    $toast.success($t("capsules.saved"));
  } catch {
    $toast.error($t("capsules.noCamera"));
  }
}

const ticker = setInterval(() => {
  missionNow.value = Date.now();
  if (!active.value) return;
  if (!mission.value) {
    if (Date.now() - lastMissionTry > 20000) {
      lastMissionTry = Date.now();
      ensureMission();
    }
    return;
  }
  if (missionRemaining.value <= 0) {
    mission.value = null;
    $toast.info($t("mission.expired"));
  } else if (missionDistance.value <= MISSION_RADIUS_M) {
    finishMission();
  }
}, 1000);

onBeforeUnmount(() => {
  clearInterval(ticker);
  window.removeEventListener("deviceorientationabsolute", onHeading);
  window.removeEventListener("deviceorientation", onHeading);
});

watch(lastReveal, (reveal) => {
  if (!reveal?.cells?.length) return;
  mapRef.value?.addCells(reveal.cells);
});

let sawAbsoluteHeading = false;
function onHeading(event) {
  if (event.type === "deviceorientationabsolute") sawAbsoluteHeading = true;
  if (event.type === "deviceorientation" && sawAbsoluteHeading) return;
  const raw = event.webkitCompassHeading ?? event.alpha;
  if (!Number.isFinite(raw)) return;
  // Android's alpha runs counter-clockwise; iOS already reports a heading.
  heading.value = Number.isFinite(event.webkitCompassHeading) ? raw : 360 - raw;
}

let lastHeadingPoint = null;
watch(lastFix, (fix) => {
  if (!fix) return;
  player.value = { lng: fix.lng, lat: fix.lat };
  // GPS course is the fallback when the device exposes no compass.
  if (Number.isFinite(fix.heading)) {
    heading.value = fix.heading;
  } else if (
    lastHeadingPoint &&
    haversineMeters(lastHeadingPoint, player.value) > 4
  ) {
    heading.value = bearingDegrees(lastHeadingPoint, player.value);
  }
  lastHeadingPoint = player.value;
});

onMounted(async () => {
  if (typeof window !== "undefined") {
    window.addEventListener("deviceorientationabsolute", onHeading, true);
    window.addEventListener("deviceorientation", onHeading, true);
  }
  try {
    await realm.init();
    cells.value = await realm.getAllCells();
    await realm.loadDiscoveries();
    buildings.value = await realm.getBuildings();
    mission.value = await realm.getActiveMission();
    capsules.value = await realm.getCapsules();
    const activeExpedition = realm.stats.value?.activeExpedition;
    if (activeExpedition?.id) {
      const points = await realm.getTrackPoints(activeExpedition.id);
      if (points.length) {
        const last = points[points.length - 1];
        player.value = { lng: last.lng, lat: last.lat };
      }
      // The expedition was never ended (app killed / phone rebooted), so pick
      // tracking back up instead of leaving an orphan row behind.
      await start();
    }
  } catch {
    bootError.value = $t("errors.generic");
  }
});
</script>

<style scoped lang="scss">
.map-page {
  position: absolute;
  inset: 0;
  overflow: hidden;
}

.hud {
  position: absolute;
  z-index: 4;
  inset-inline: 12px;
  top: calc(10px + var(--app-safe-area-top, 0px));
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
}

.hud-top {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 3px 9px;
  border-radius: 3px;
  font-size: 0.74rem;
  font-weight: 600;
  color: var(--text-sub);
  background: color-mix(in srgb, var(--bg-surface) 88%, transparent);
  border: 1px solid var(--border-color);
  backdrop-filter: blur(8px);

  &.soft {
    color: var(--text-muted);
  }

  &.sim {
    color: var(--warning);
    border-color: var(--warning);
    background: var(--warning-soft);
  }

  &.mission {
    gap: 5px;
    color: var(--warning);
    border-color: var(--warning);
    background: var(--warning-soft);

    .mission-arrow {
      transition: transform 0.4s ease;
    }
  }

  &.capsule {
    pointer-events: auto;
    font: inherit;
    cursor: pointer;
    color: var(--primary);
    background: var(--bg-surface);
  }

  &.coins {
    color: var(--primary);
    font-variant-numeric: tabular-nums;
  }
}

.photo-input {
  display: none;
}

.pill.status {
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--text-muted);
  }

  &.live {
    color: var(--success);
    .dot {
      background: var(--success);
      box-shadow: 0 0 0 4px var(--success-soft);
    }
  }

  &.waiting {
    color: var(--warning);
    .dot {
      background: var(--warning);
    }
  }

  &.paused {
    color: var(--text-sub);
  }

  &.idle {
    color: var(--primary);
    .dot {
      background: var(--primary);
    }
  }
}

.hud-metrics {
  display: flex;
  gap: 8px;
}

.metric {
  min-width: 104px;
  padding: 8px 12px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--bg-surface) 90%, transparent);
  border: 1px solid var(--border-color);
  backdrop-filter: blur(10px);

  b {
    display: block;
    font-size: 1.06rem;
    color: var(--text-primary);
    line-height: 1.2;
  }

  span {
    font-size: 0.68rem;
    color: var(--text-muted);
  }
}

.hud-error,
.hud-hint {
  align-self: flex-start;
  margin: 0;
  padding: 5px 10px;
  border-radius: 3px;
  font-size: 0.76rem;
  background: color-mix(in srgb, var(--bg-surface) 90%, transparent);
  border: 1px solid var(--border-color);
}

.hud-error {
  color: var(--danger);
  border-color: var(--danger);
  background: var(--danger-soft);
}

.hud-hint {
  color: var(--warning);
}

.dock {
  position: absolute;
  z-index: 4;
  inset-inline: 14px;
  bottom: calc(16px + var(--app-safe-area-bottom, 0px));
  display: flex;
  gap: 10px;

  :deep(.btn) {
    flex: 1;
    min-height: 52px;
  }
}

.dock-icon {
  flex: 0 0 52px;
  min-height: 52px;
  border-radius: 3px;
  border: 1px solid var(--border-color);
  background: color-mix(in srgb, var(--bg-surface) 90%, transparent);
  color: var(--primary);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  backdrop-filter: blur(8px);

  &:active {
    transform: scale(0.94);
  }
}

.capsule-list {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  img {
    width: 100%;
    aspect-ratio: 1;
    object-fit: cover;
    border-radius: 3px;
    border: 1px solid var(--border-color);
  }

  span {
    font-size: 0.7rem;
    color: var(--text-muted);
  }
}

.capsule-shot {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  text-align: inherit;
  cursor: pointer;

  &:active img {
    transform: scale(0.97);
  }

  &.locked {
    cursor: default;
    text-align: center;

    span {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      color: var(--text-muted);
    }
  }
}

.capsule-blur {
  filter: blur(10px) saturate(0.7);
  opacity: 0.65;
}

.capsule-lock {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  color: var(--text-primary);
  filter: drop-shadow(0 1px 4px rgba(0, 0, 0, 0.7));
}

.summary-sub {
  margin: 0 0 16px;
  color: var(--text-sub);
  line-height: 1.6;
  font-size: 0.9rem;
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.summary-cell {
  padding: 14px 8px;
  border-radius: 14px;
  text-align: center;
  background: var(--bg-elevated);
  border: 1px solid var(--border-color);

  b {
    display: block;
    font-size: 1.1rem;
    color: var(--primary);
  }

  span {
    font-size: 0.72rem;
    color: var(--text-muted);
  }
}

.build-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.build-option {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  border: 1px solid var(--border-color);
  border-radius: 12px;
  background: var(--bg-elevated);
  color: var(--text-primary);
  font: inherit;
  text-align: start;
  cursor: pointer;

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.build-tier {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  color: var(--primary);
}

.build-meta {
  font-size: 0.8rem;
  color: var(--text-muted);
}
</style>
