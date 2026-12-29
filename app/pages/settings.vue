<template>
  <div class="page">
    <RealmPageHeader
      :title="$t('settings.title')"
      :subtitle="$t('settings.subtitle')"
      icon="mdi:cog-outline"
    />

    <section class="card">
      <h2 class="card-title">{{ $t("settings.exploration") }}</h2>
      <div class="field-head">
        <label for="reveal-radius">{{ $t("settings.revealRadius") }}</label>
        <span>{{ $t("settings.radius", { m: radius }) }}</span>
      </div>
      <input
        id="reveal-radius"
        v-model.number="radius"
        type="range"
        min="20"
        max="60"
        step="5"
        class="range"
        @change="saveRadius"
      />
      <p class="hint">{{ $t("settings.revealRadiusHint") }}</p>
    </section>

    <section class="card">
      <h2 class="card-title">{{ $t("settings.appearance") }}</h2>
      <div class="row">
        <strong>{{ $t("settings.dark") }}</strong>
        <button
          type="button"
          class="switch"
          :class="{ on: isDark }"
          role="switch"
          :aria-checked="isDark"
          :aria-label="$t('settings.dark')"
          @click="setDark(!isDark)"
        >
          <span />
        </button>
      </div>
      <div class="row">
        <strong>{{ $t("settings.language") }}</strong>
        <div class="seg">
          <button
            type="button"
            :class="{ active: locale === 'ar' }"
            @click="setLocale('ar')"
          >
            {{ $t("settings.arabic") }}
          </button>
          <button
            type="button"
            :class="{ active: locale === 'en' }"
            @click="setLocale('en')"
          >
            {{ $t("settings.english") }}
          </button>
        </div>
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">{{ $t("settings.data") }}</h2>
      <p class="hint">{{ $t("settings.backupHint") }}</p>
      <div class="btn-col">
        <SharedUiButtonBase
          variant="outline"
          icon-left="mdi:download"
          :loading="exporting"
          @click="exportBackup"
        >
          {{ $t("settings.export") }}
        </SharedUiButtonBase>
        <SharedUiButtonBase
          variant="outline"
          icon-left="mdi:upload"
          @click="backupInput?.click()"
        >
          {{ $t("settings.import") }}
        </SharedUiButtonBase>
      </div>
      <input
        ref="backupInput"
        type="file"
        accept=".realm,application/json"
        class="hidden-input"
        @change="onBackupFile"
      />

      <div class="row storage-row">
        <strong>{{ $t("settings.storage") }}</strong>
        <span class="muted">
          {{
            storageMode === "sqlite"
              ? $t("settings.storageSqlite")
              : $t("settings.storageMemory")
          }}
        </span>
      </div>

      <SharedUiButtonBase
        variant="error"
        ghost
        icon-left="mdi:delete-forever"
        @click="showDelete = true"
      >
        {{ $t("settings.deleteAll") }}
      </SharedUiButtonBase>
    </section>

    <section class="card">
      <h2 class="card-title">{{ $t("settings.mapPack") }}</h2>
      <p class="hint">{{ $t("settings.mapPackHint") }}</p>
      <div class="pack-row">
        <div class="pack-icon">
          <Icon name="mdi:map-legend" size="22" />
        </div>
        <div>
          <strong>
            {{
              packInfo
                ? $t("settings.mapPackInstalled")
                : $t("settings.mapPackNone")
            }}
          </strong>
          <span v-if="packInfo" class="muted">{{ packSizeText }}</span>
        </div>
      </div>
      <div class="btn-col">
        <SharedUiButtonBase
          variant="outline"
          icon-left="mdi:upload"
          :loading="busyPack"
          @click="packInput?.click()"
        >
          {{ $t("settings.mapPackImport") }}
        </SharedUiButtonBase>
        <SharedUiButtonBase
          v-if="packInfo"
          variant="error"
          ghost
          icon-left="mdi:delete-outline"
          @click="dropPack"
        >
          {{ $t("settings.mapPackRemove") }}
        </SharedUiButtonBase>
      </div>
      <p class="hint small">{{ $t("settings.mapPackNote") }}</p>
      <input
        ref="packInput"
        type="file"
        accept=".pmtiles"
        class="hidden-input"
        @change="onPackFile"
      />
    </section>

    <section class="card">
      <h2 class="card-title">{{ $t("settings.background") }}</h2>
      <p class="hint">{{ $t("settings.backgroundHint") }}</p>
      <SharedUiButtonBase
        v-if="isNativePlatform"
        variant="outline"
        icon-left="mdi:battery-lock-open"
        @click="openBatterySettings"
      >
        {{ $t("settings.batteryOpen") }}
      </SharedUiButtonBase>
      <p v-else class="hint small">{{ $t("settings.backgroundWeb") }}</p>
    </section>

    <section class="card">
      <NuxtLink to="/about" class="nav-row">
        <div class="nav-icon"><Icon name="mdi:information-outline" size="20" /></div>
        <strong>{{ $t("settings.about") }}</strong>
        <Icon name="mdi:chevron-left" size="20" class="chev" />
      </NuxtLink>
      <button type="button" class="nav-row" @click="replayOnboarding">
        <div class="nav-icon"><Icon name="mdi:compass-outline" size="20" /></div>
        <strong>{{ $t("settings.onboarding") }}</strong>
        <Icon name="mdi:chevron-left" size="20" class="chev" />
      </button>
    </section>

    <SharedUiDialogAppModal
      v-model="showImport"
      :title="$t('settings.import')"
      max-width="380px"
    >
      <p class="modal-text">{{ $t("settings.importHint") }}</p>
      <template #actions>
        <SharedUiButtonBase
          variant="outline"
          :loading="importing"
          @click="runImport('merge')"
        >
          {{ $t("settings.importMerge") }}
        </SharedUiButtonBase>
        <SharedUiButtonBase
          variant="error"
          :loading="importing"
          @click="runImport('replace')"
        >
          {{ $t("settings.importReplace") }}
        </SharedUiButtonBase>
      </template>
    </SharedUiDialogAppModal>

    <SharedUiDialogAppModal
      v-model="showDelete"
      :title="$t('settings.deleteAll')"
      max-width="380px"
    >
      <p class="modal-text">{{ $t("settings.deleteWarning") }}</p>
      <template #actions>
        <SharedUiButtonBase variant="outline" @click="showDelete = false">
          {{ $t("cancel") }}
        </SharedUiButtonBase>
        <SharedUiButtonBase
          variant="error"
          icon-left="mdi:delete-forever"
          :loading="deleting"
          @click="deleteAll"
        >
          {{ $t("delete") }}
        </SharedUiButtonBase>
      </template>
    </SharedUiDialogAppModal>
  </div>
</template>

<script setup>
const { locale, setLocale, t: $t } = useI18n();
const { $toast } = useNuxtApp();
const router = useRouter();
const { isDark, setDark } = useTheme();
const realm = useRealm();
const { settings, storageMode } = realm;
const { getMapPack, importPack, removePack } = useMapPack();
const { active: tracking, stop: stopExpedition } = useExpedition();

const radius = ref(35);
const exporting = ref(false);
const importing = ref(false);
const deleting = ref(false);
const busyPack = ref(false);
const packInfo = ref(null);
const backupInput = ref(null);
const packInput = ref(null);
const pendingImport = ref("");
const showImport = ref(false);
const showDelete = ref(false);

const isNativePlatform =
  typeof window !== "undefined" && Boolean(window?.Capacitor?.isNativePlatform?.());

async function openBatterySettings() {
  try {
    const { registerPlugin } = await import("@capacitor/core");
    await registerPlugin("RealmLocation").openBatterySettings();
  } catch {
    $toast.error($t("errors.generic"));
  }
}

watch(
  settings,
  (value) => {
    if (Number.isFinite(value?.revealRadius)) radius.value = value.revealRadius;
  },
  { immediate: true },
);

const packSizeText = computed(() => {
  const bytes = Number(packInfo.value?.size) || 0;
  return bytes ? `${formatNumber(bytes / 1048576, locale.value, { maximumFractionDigits: 1 })} ${$t("units.mb")}` : "";
});

async function saveRadius() {
  try {
    await realm.saveSettings({ revealRadius: Number(radius.value) });
    $toast.success($t("settings.saved"));
  } catch {
    $toast.error($t("errors.generic"));
  }
}

async function exportBackup() {
  exporting.value = true;
  try {
    await realm.shareBackup();
    $toast.success($t("settings.exported"));
  } catch (error) {
    if (!/cancel/i.test(error?.message ?? "")) {
      $toast.error($t("errors.generic"));
    }
  } finally {
    exporting.value = false;
  }
}

async function onBackupFile(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  try {
    pendingImport.value = await file.text();
    showImport.value = true;
  } catch {
    $toast.error($t("errors.generic"));
  }
}

async function runImport(mode) {
  if (!pendingImport.value || importing.value) return;
  importing.value = true;
  try {
    await realm.importBackup(pendingImport.value, { mode });
    showImport.value = false;
    pendingImport.value = "";
    $toast.success($t("settings.imported"));
  } catch {
    $toast.error($t("errors.invalidBackup"));
  } finally {
    importing.value = false;
  }
}

async function deleteAll() {
  deleting.value = true;
  try {
    if (tracking.value) await stopExpedition();
    await realm.deleteAll();
    showDelete.value = false;
    $toast.success($t("settings.deleted"));
  } catch {
    $toast.error($t("errors.generic"));
  } finally {
    deleting.value = false;
  }
}

async function onPackFile(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  busyPack.value = true;
  try {
    await importPack(file);
    packInfo.value = await getMapPack();
    $toast.success($t("settings.mapPackImported"));
  } catch {
    $toast.error($t("errors.mapPack"));
  } finally {
    busyPack.value = false;
  }
}

async function dropPack() {
  busyPack.value = true;
  try {
    await removePack();
    packInfo.value = null;
    $toast.success($t("settings.mapPackRemoved"));
  } catch {
    $toast.error($t("errors.generic"));
  } finally {
    busyPack.value = false;
  }
}

function replayOnboarding() {
  localStorage.removeItem("realmwalkers.onboarded");
  router.push("/onboarding");
}

onMounted(async () => {
  await realm.init();
  packInfo.value = await getMapPack().catch(() => null);
});
</script>

<style scoped lang="scss">
.page {
  padding: calc(18px + var(--app-safe-area-top, 0px)) 16px 26px;
  max-width: 760px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.card {
  padding: 16px 0 4px;
  border-top: 1px solid var(--border-color);
}

.card-title {
  margin: 0 0 14px;
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--primary);
}

.field-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;

  label {
    margin: 0;
    font-size: 0.88rem;
    color: var(--text-primary);
  }

  span {
    color: var(--primary);
    font-size: 0.82rem;
    font-weight: 700;
  }
}

.range {
  width: 100%;
  margin: 12px 0 4px;
  accent-color: var(--primary);
  min-height: 32px;
}

.hint {
  margin: 8px 0 0;
  font-size: 0.76rem;
  line-height: 1.6;
  color: var(--text-muted);

  &.small {
    font-size: 0.72rem;
  }
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 44px;

  & + .row {
    border-top: 1px solid var(--border-color);
  }

  strong {
    font-size: 0.88rem;
    color: var(--text-primary);
    font-weight: 600;
  }
}

.storage-row {
  margin-top: 8px;
  border-top: 1px solid var(--border-color) !important;
}

.muted {
  color: var(--text-muted);
  font-size: 0.78rem;
}

.switch {
  position: relative;
  width: 50px;
  height: 30px;
  border-radius: 999px;
  border: 1px solid var(--border-color);
  background: var(--bg-elevated);
  cursor: pointer;
  transition: background-color 0.2s ease, border-color 0.2s ease;

  span {
    position: absolute;
    top: 3px;
    inset-inline-start: 3px;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--text-muted);
    transition: transform 0.2s ease, background-color 0.2s ease;
  }

  &.on {
    background: var(--primary-soft);
    border-color: var(--primary);

    span {
      background: var(--primary);
      transform: translateX(20px);
    }
  }
}

[dir="rtl"] .switch.on span {
  transform: translateX(-20px);
}

.seg {
  display: inline-flex;
  padding: 3px;
  border-radius: 10px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-color);

  button {
    min-height: 34px;
    padding: 0 12px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.78rem;
    cursor: pointer;

    &.active {
      background: var(--primary);
      color: #fff;
      font-weight: 700;
    }
  }
}

.btn-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;

  :deep(.btn) {
    width: 100%;
    justify-content: flex-start;
  }
}

.hidden-input {
  display: none;
}

.pack-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  border-radius: 12px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-color);

  strong {
    display: block;
    font-size: 0.84rem;
    color: var(--text-primary);
  }

  span {
    font-size: 0.7rem;
  }
}

.pack-icon {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  color: var(--primary);
  background: var(--primary-soft);
}

.nav-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 50px;
  padding: 6px 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-decoration: none;
  cursor: pointer;

  & + .nav-row {
    border-top: 1px solid var(--border-color);
  }

  strong {
    flex: 1;
    text-align: start;
    font-size: 0.88rem;
    color: var(--text-primary);
    font-weight: 600;
  }
}

.nav-icon {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  color: var(--primary);
  background: var(--primary-soft);
}

.chev {
  color: var(--text-muted);
}

[dir="rtl"] .chev {
  transform: scaleX(-1);
}

.modal-text {
  margin: 0;
  color: var(--text-sub);
  line-height: 1.65;
  font-size: 0.9rem;
}
</style>
