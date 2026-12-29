<template>
  <div class="page">
    <RealmPageHeader
      :title="$t('about.title')"
      icon="mdi:information-outline"
    >
      <template #actions>
        <SharedUiButtonBase
          variant="ghost"
          :icon-left="isRtl ? 'mdi:arrow-right' : 'mdi:arrow-left'"
          :aria-label="$t('back')"
          @click="router.back()"
        />
      </template>
    </RealmPageHeader>

    <section class="hero">
      <div class="sigil"><Icon name="mdi:map-marker-path" size="34" /></div>
      <h2>{{ $t("appName") }}</h2>
      <span class="offline-pill">
        <Icon name="mdi:wifi-off" size="15" />
        {{ $t("about.offline") }}
      </span>
    </section>

    <section class="card">
      <p>{{ $t("about.p1") }}</p>
      <p>{{ $t("about.p2") }}</p>
    </section>

    <section class="card safety">
      <div class="card-icon"><Icon name="mdi:shield-alert-outline" size="20" /></div>
      <p>{{ $t("about.safety") }}</p>
    </section>

    <section class="card muted-card">
      <p>{{ $t("about.attribution") }}</p>
    </section>

    <footer class="foot">
      <span>{{ $t("about.version") }} {{ version }}</span>
      <span>{{ $t("about.madeWith") }}</span>
    </footer>
  </div>
</template>

<script setup>
const { locale, t: $t } = useI18n();
const router = useRouter();
const version = useRuntimeConfig().public.version;

const isRtl = computed(() => locale.value === "ar");
</script>

<style scoped lang="scss">
.page {
  padding: calc(18px + var(--app-safe-area-top, 0px)) 16px 26px;
  max-width: 760px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.hero {
  text-align: center;
  padding: 18px 12px 8px;

  h2 {
    margin: 10px 0 8px;
    font-size: 1.3rem;
    color: var(--text-primary);
  }
}

.sigil {
  width: 70px;
  height: 70px;
  margin: 0 auto;
  border-radius: 22px;
  display: grid;
  place-items: center;
  color: var(--primary);
  background: var(--bg-surface);
  border: 1px solid var(--border-color);
  box-shadow: 0 10px 34px rgba(0, 0, 0, 0.4);
}

.offline-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.72rem;
  color: var(--success);
  background: var(--success-soft);
  border: 1px solid var(--success);
}

.card {
  padding: 16px;
  border-radius: 16px;
  background: var(--bg-surface);
  border: 1px solid var(--border-color);

  p {
    margin: 0;
    font-size: 0.86rem;
    line-height: 1.75;
    color: var(--text-sub);

    & + p {
      margin-top: 10px;
    }
  }
}

.safety {
  display: flex;
  gap: 12px;
  align-items: flex-start;

  p {
    color: var(--warning);
  }
}

.card-icon {
  flex: 0 0 auto;
  width: 38px;
  height: 38px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  color: var(--warning);
  background: var(--warning-soft);
}

.muted-card p {
  color: var(--text-muted);
  font-size: 0.76rem;
}

.foot {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 4px;
  font-size: 0.72rem;
  color: var(--text-muted);
  flex-wrap: wrap;
}
</style>
