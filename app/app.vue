<template>
  <div class="app-shell">
    <div v-if="phase === 'loading'" class="boot">
      <div class="boot-sigil">
        <Icon name="mdi:map-marker-path" size="40" />
      </div>
      <p class="boot-name">{{ $t("appName") }}</p>
      <p class="boot-tag">{{ $t("tagline") }}</p>
      <SharedUiIndicatorsProgress type="spinner" size="sm" />
    </div>

    <div v-else-if="phase === 'error'" class="boot">
      <Icon name="mdi:alert-circle-outline" size="38" class="boot-error" />
      <p class="boot-tag">{{ error }}</p>
      <SharedUiButtonBase @click="boot">{{ $t("retry") }}</SharedUiButtonBase>
    </div>

    <template v-else>
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
      <SharedUiFeedbackToast position="center" :duration="4000" />
    </template>

    <SharedUiDialogAppModal
      v-model="showExit"
      :title="$t('exit_title')"
      max-width="360px"
    >
      <p class="exit-text">{{ $t("exit_subtitle") }}</p>
      <template #actions>
        <SharedUiButtonBase variant="outline" @click="showExit = false">
          {{ $t("cancel") }}
        </SharedUiButtonBase>
        <SharedUiButtonBase
          variant="error"
          icon-left="mdi:exit-to-app"
          @click="exitApp"
        >
          {{ $t("exit_action") }}
        </SharedUiButtonBase>
      </template>
    </SharedUiDialogAppModal>
  </div>
</template>

<script setup>
import { App as CapacitorApp } from "@capacitor/app";

const { t: $t } = useI18n();
useHead(() => ({ title: $t("appName") }));

const router = useRouter();
const { handlerStack } = useBackButton();
const { applyStatusBarTheme } = useStatusBar();
const { isDark, init: initTheme } = useTheme();
const realm = useRealm();

const phase = ref("loading");
const error = ref("");
const showExit = ref(false);

const isNative = () =>
  typeof window !== "undefined" && Boolean(window?.Capacitor?.isNativePlatform?.());

let splashHidden = false;
async function hideSplash() {
  if (splashHidden) return;
  splashHidden = true;
  try {
    const { Capacitor } = await import("@capacitor/core");
    if (!Capacitor.isNativePlatform()) return;
    const { SplashScreen } = await import("@capacitor/splash-screen");
    await SplashScreen.hide({ fadeOutDuration: 300 });
  } catch {
    // Web or plugin unavailable.
  }
}

const isOnboarded = () =>
  localStorage.getItem("realmwalkers.onboarded") === "true";

async function boot() {
  phase.value = "loading";
  error.value = "";
  try {
    initTheme();
    applyStatusBarTheme(isDark.value);
    await router.isReady();
    await realm.init();
    if (!isOnboarded() && router.currentRoute.value.path !== "/onboarding") {
      await router.replace("/onboarding");
    }
    phase.value = "app";
  } catch (err) {
    error.value = err?.message || $t("errors.generic");
    phase.value = "error";
  } finally {
    hideSplash();
  }
}

const exitApp = async () => {
  showExit.value = false;
  if (!isNative()) return;
  CapacitorApp.exitApp();
};

const handleBack = async () => {
  if (handlerStack.value.length > 0) {
    const last = handlerStack.value.pop();
    await last();
    return;
  }
  if (router.options.history.state?.back != null) {
    router.back();
    return;
  }
  if (router.currentRoute.value.path !== "/") {
    await router.replace("/");
    return;
  }
  showExit.value = true;
};

onMounted(async () => {
  await boot();
  if (isNative()) {
    CapacitorApp.addListener("backButton", handleBack);
  } else if (import.meta.client) {
    window.addEventListener("keydown", onKeydown);
  }
  const failsafe = setTimeout(hideSplash, 8000);
  onUnmounted(() => clearTimeout(failsafe));
});

function onKeydown(event) {
  if (event.key === "Escape" && handlerStack.value.length === 0) {
    document.activeElement?.blur?.();
  }
}

watch(isDark, (dark) => applyStatusBarTheme(dark));

onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  try {
    CapacitorApp.removeAllListeners();
  } catch {
    // Not running natively.
  }
});
</script>

<style lang="scss" scoped>
.app-shell {
  height: 100dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-page);
}

.boot {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 2rem;
  text-align: center;
  background:
    radial-gradient(circle at 50% 35%, rgba(201, 162, 39, 0.14), transparent 55%),
    var(--bg-page);
}

.boot-sigil {
  width: 82px;
  height: 82px;
  border-radius: 26px;
  display: grid;
  place-items: center;
  color: var(--primary);
  border: 1px solid var(--border-color);
  background: var(--bg-surface);
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.45);
}

.boot-name {
  margin: 0.4rem 0 0;
  font-size: 1.6rem;
  font-weight: 800;
  letter-spacing: 0.02em;
  color: var(--text-primary);
}

.boot-tag {
  margin: 0 0 0.5rem;
  max-width: 300px;
  color: var(--text-sub);
  font-size: 0.9rem;
  line-height: 1.6;
}

.boot-error {
  color: var(--danger);
}

.exit-text {
  margin: 0;
  color: var(--text-sub);
  line-height: 1.6;
}
</style>
