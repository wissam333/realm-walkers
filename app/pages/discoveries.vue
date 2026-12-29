<template>
  <div class="page">
    <RealmPageHeader
      :title="$t('discoveries.title')"
      :subtitle="$t('discoveries.subtitle')"
      icon="mdi:binoculars"
    >
      <template #actions>
        <span v-if="items.length" class="count-pill">
          {{ $t("discoveries.count", { count: items.length }) }}
        </span>
      </template>
    </RealmPageHeader>

    <SharedUiFeedbackEmptyState
      v-if="!items.length"
      icon="mdi:map-search-outline"
      title="discoveries.emptyTitle"
      description="discoveries.empty"
    />

    <ul v-else class="list">
      <li v-for="item in items" :key="`${item.x}:${item.y}`" class="item">
        <div class="item-icon" :class="item.kind">
          <Icon :name="iconFor(item.kind)" size="21" />
        </div>
        <div class="item-text">
          <strong>{{ item.name || $t(`landmark.${item.kind}`) }}</strong>
          <span>
            <template v-if="item.name">
              {{ $t(`landmark.${item.kind}`) }} ·
            </template>
            {{
              $t("discoveries.foundAt", {
                date: formatDate(item.found_at, locale),
              })
            }}
          </span>
        </div>
      </li>
    </ul>
  </div>
</template>

<script setup>
const { locale, t: $t } = useI18n();
const realm = useRealm();
const { discoveries } = realm;

const items = computed(() =>
  [...(discoveries.value ?? [])].sort(
    (a, b) => (b.found_at ?? 0) - (a.found_at ?? 0),
  ),
);

const ICONS = {
  grove: "mdi:pine-tree",
  peak: "mdi:image-filter-hdr",
  cave: "mdi:tunnel-outline",
  spring: "mdi:water",
  river: "mdi:waves",
  shore: "mdi:beach",
  vista: "mdi:binoculars",
  ruin: "mdi:castle",
  relic: "mdi:diamond-stone",
  camp: "mdi:campfire",
  shrine: "mdi:temple-buddhist-outline",
};

const iconFor = (kind) => ICONS[kind] ?? "mdi:map-marker-star";

onMounted(async () => {
  await realm.init();
  await realm.loadDiscoveries();
});
</script>

<style scoped lang="scss">
.page {
  padding: calc(18px + var(--app-safe-area-top, 0px)) 16px 26px;
  max-width: 760px;
  margin: 0 auto;
}

.count-pill {
  align-self: center;
  padding: 3px 8px;
  border-radius: 2px;
  font-size: 0.72rem;
  color: var(--primary);
  background: transparent;
  border: 1px solid var(--primary-mid);
  white-space: nowrap;
}

.list {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  border-top: 1px solid var(--border-color);
}

.item {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 2px;
  border-bottom: 1px solid var(--border-color);
}

.item-icon {
  width: 34px;
  height: 34px;
  flex: 0 0 auto;
  border-radius: 2px;
  display: grid;
  place-items: center;
  color: var(--primary);
  border: 1.5px solid currentColor;

  &.chest {
    color: var(--warning);
  }
  &.shrine {
    color: var(--success);
  }
  &.tavern {
    color: var(--secondary);
  }
}

.item-text {
  flex: 1;
  min-width: 0;

  strong {
    display: block;
    font-size: 0.95rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  span {
    font-size: 0.72rem;
    color: var(--text-muted);
  }
}
</style>
