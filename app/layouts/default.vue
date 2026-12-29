<template>
  <div class="game-shell" :class="locale === 'ar' ? 'bodyAR' : 'bodyEN'">
    <main class="game-main">
      <slot />
    </main>

    <nav class="tabbar" :aria-label="$t('appName')">
      <NuxtLink
        v-for="tab in tabs"
        :key="tab.to"
        :to="tab.to"
        class="tab"
        :class="{ active: isActive(tab.to) }"
        :aria-current="isActive(tab.to) ? 'page' : undefined"
      >
        <span class="tab-icon"><Icon :name="tab.icon" size="23" /></span>
        <span class="tab-label">{{ $t(tab.label) }}</span>
      </NuxtLink>
    </nav>
  </div>
</template>

<script setup>
const { locale, setLocale } = useI18n();
const route = useRoute();
const { init: initTheme } = useTheme();

const tabs = [
  { to: "/", label: "nav.map", icon: "mdi:map-outline" },
  { to: "/stats", label: "nav.stats", icon: "mdi:chart-arc" },
  { to: "/discoveries", label: "nav.discoveries", icon: "mdi:binoculars" },
  { to: "/settings", label: "nav.settings", icon: "mdi:cog-outline" },
];

const isActive = (to) => (to === "/" ? route.path === "/" : route.path.startsWith(to));

const applyDocumentLocale = (value) => {
  if (!import.meta.client) return;
  const dir = value === "ar" ? "rtl" : "ltr";
  document.documentElement.lang = value;
  document.documentElement.dir = dir;
  localStorage.setItem("locale", value);
};

onMounted(() => {
  initTheme();
  const saved = localStorage.getItem("locale");
  if ((saved === "ar" || saved === "en") && saved !== locale.value) {
    setLocale(saved);
  }
  applyDocumentLocale(locale.value);
});

watch(locale, (value) => applyDocumentLocale(value));
</script>

<style lang="scss" scoped>
.game-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-page);
}

.game-main {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior-y: contain;
}

.tabbar {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  align-items: stretch;
  gap: 2px;
  padding: 6px 10px calc(6px + var(--app-safe-area-bottom, 0px));
  border-top: 1px solid var(--border-color);
  background: color-mix(in srgb, var(--bg-surface) 94%, transparent);
  backdrop-filter: blur(12px);
}

.tab {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-height: 52px;
  border-radius: 12px;
  color: var(--text-muted);
  text-decoration: none;
  transition: color 0.18s ease, background-color 0.18s ease;

  &:active {
    background: var(--primary-soft);
  }

  &.active {
    color: var(--primary);
    background: var(--primary-soft);

    .tab-label {
      font-weight: 700;
    }
  }
}

.tab-icon {
  display: flex;
  align-items: center;
  justify-content: center;
}

.tab-label {
  font-size: 0.7rem;
  font-weight: 500;
  line-height: 1;
}
</style>
