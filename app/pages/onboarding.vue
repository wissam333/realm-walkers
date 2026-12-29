<template>
  <div
    class="onboarding"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    :class="locale === 'ar' ? 'bodyAR' : 'bodyEN'"
  >
    <header class="brand">
      <div class="sigil"><Icon name="mdi:map-marker-path" size="34" /></div>
      <h1>{{ $t("onboarding.title") }}</h1>
      <p>{{ $t("onboarding.subtitle") }}</p>
    </header>

    <div class="cards">
      <section
        v-for="card in cards"
        :key="card.key"
        class="info-card"
        :class="card.tone"
      >
        <div class="info-icon"><Icon :name="card.icon" size="24" /></div>
        <div>
          <h2>{{ $t(card.title) }}</h2>
          <p>{{ $t(card.body) }}</p>
        </div>
      </section>
    </div>

    <footer class="actions">
      <SharedUiButtonBase
        size="lg"
        icon-left="mdi:compass-outline"
        @click="finish"
      >
        {{ $t("onboarding.start") }}
      </SharedUiButtonBase>
      <button type="button" class="skip" @click="finish">
        {{ $t("onboarding.skip") }}
      </button>
    </footer>
  </div>
</template>

<script setup>
definePageMeta({ layout: false });

const router = useRouter();
const { locale } = useI18n();

const cards = [
  {
    key: "safety",
    tone: "danger",
    icon: "mdi:shield-alert-outline",
    title: "onboarding.safetyTitle",
    body: "onboarding.safetyBody",
  },
  {
    key: "location",
    tone: "primary",
    icon: "mdi:crosshairs-gps",
    title: "onboarding.locationTitle",
    body: "onboarding.locationBody",
  },
  {
    key: "background",
    tone: "warning",
    icon: "mdi:cellphone-arrow-down",
    title: "onboarding.backgroundTitle",
    body: "onboarding.backgroundBody",
  },
  {
    key: "offline",
    tone: "success",
    icon: "mdi:wifi-off",
    title: "onboarding.offlineTitle",
    body: "onboarding.offlineBody",
  },
];

function finish() {
  localStorage.setItem("realmwalkers.onboarded", "true");
  router.replace("/");
}
</script>

<style lang="scss" scoped>
.onboarding {
  height: 100dvh;
  overflow-y: auto;
  padding: calc(20px + var(--app-safe-area-top, 0px)) 20px 0;
  background: var(--bg-page);
  box-sizing: border-box;
}

.brand {
  text-align: center;
  padding: 22px 4px 24px;

  h1 {
    margin: 14px 0 6px;
    font-size: 1.62rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text-primary);
  }

  p {
    margin: 0 auto;
    max-width: 340px;
    color: var(--text-sub);
    line-height: 1.65;
    font-size: 0.92rem;
  }
}

.sigil {
  width: 64px;
  height: 64px;
  margin: 0 auto;
  border-radius: 3px;
  display: grid;
  place-items: center;
  color: var(--primary);
  border: 1.5px solid var(--primary);
  transform: rotate(-3deg);
}

.cards {
  display: flex;
  flex-direction: column;
  gap: 0;
  max-width: 560px;
  margin: 0 auto;
  border-top: 1px solid var(--border-color);
}

.info-card {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  padding: 16px 2px;
  border-bottom: 1px solid var(--border-color);

  h2 {
    margin: 0 0 4px;
    font-size: 0.98rem;
    color: var(--text-primary);
  }

  p {
    margin: 0;
    color: var(--text-sub);
    font-size: 0.86rem;
    line-height: 1.6;
  }
}

.info-icon {
  flex: 0 0 auto;
  width: 36px;
  height: 36px;
  border-radius: 2px;
  display: grid;
  place-items: center;
  color: var(--primary);
  border: 1.5px solid currentColor;
}

.info-card.danger .info-icon {
  color: var(--danger);
}
.info-card.warning .info-icon {
  color: var(--warning);
}
.info-card.success .info-icon {
  color: var(--success);
}

.actions {
  position: sticky;
  bottom: 0;
  z-index: 2;
  max-width: 560px;
  margin: 0 auto;
  padding: 12px 0 calc(8px + var(--app-safe-area-bottom, 0px));
  background: linear-gradient(to top, var(--bg-page) 82%, transparent);
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 10px;

  :deep(.btn) {
    width: 100%;
  }
}

.skip {
  min-height: 44px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 0.85rem;
  cursor: pointer;
}
</style>
