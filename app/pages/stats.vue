<template>
  <div class="page">
    <RealmPageHeader
      :title="$t('stats.title')"
      :subtitle="$t('stats.subtitle')"
      icon="mdi:chart-arc"
    />

    <div v-if="!stats" class="state">
      <SharedUiIndicatorsProgress
        v-if="loading"
        type="spinner"
        size="md"
      />
      <p v-else>{{ $t("errors.generic") }}</p>
    </div>

    <template v-else>
      <section class="rank-card">
        <div class="rank-top">
          <div class="rank-badge">
            <Icon name="mdi:shield-star-outline" size="26" />
          </div>
          <div class="rank-info">
            <span class="rank-label">{{ $t("stats.rank") }}</span>
            <strong>{{ $t(`rank.${stats.rank.key}`) }}</strong>
          </div>
          <div class="rank-xp">
            <b>{{ formatNumber(stats.xp, locale) }}</b>
            <span>{{ $t("stats.xp") }}</span>
          </div>
        </div>
        <SharedUiIndicatorsProgress
          :value="Math.round(stats.rank.progress * 100)"
          size="md"
        />
        <p v-if="nextRank" class="rank-next">
          {{
            $t("stats.nextRank", {
              rank: $t(`rank.${nextRank}`),
            })
          }}
          · {{ formatNumber(stats.rank.nextXp, locale) }} {{ $t("stats.xp") }}
        </p>
        <p v-else class="rank-next">{{ $t("rank.mythwalker") }} ✦</p>
      </section>

      <div class="tiles">
        <div v-for="tile in tiles" :key="tile.key" class="tile">
          <b>{{ tile.value }}</b>
          <span>
            <Icon :name="tile.icon" size="14" />
            {{ $t(tile.label) }}
          </span>
        </div>
      </div>

      <section class="section">
        <h2 class="section-title">{{ $t("stats.achievements") }}</h2>
        <div class="achievements">
          <div
            v-for="item in achievementList"
            :key="item.code"
            class="achievement"
            :class="{ unlocked: item.unlocked }"
          >
            <div class="ach-icon">
              <Icon
                :name="item.unlocked ? 'mdi:trophy' : 'mdi:lock-outline'"
                size="19"
              />
            </div>
            <div class="ach-text">
              <strong>{{ $t(`achievement.${item.code}`) }}</strong>
              <span v-if="item.unlocked">
                {{ formatDate(item.unlocked_at, locale) }}
              </span>
              <span v-else>{{ $t("stats.locked") }}</span>
            </div>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup>
import { ACHIEVEMENTS, RANKS } from "../lib/realm/progression.js";

const { locale, t: $t } = useI18n();
const realm = useRealm();
const { stats, loading, achievements } = realm;

const nextRank = computed(() => {
  const index = stats.value?.rank?.index ?? 0;
  return RANKS[index + 1]?.key ?? null;
});

const tiles = computed(() => {
  const s = stats.value;
  if (!s) return [];
  return [
    {
      key: "cells",
      icon: "mdi:grid",
      tone: "primary",
      label: "stats.cells",
      value: formatNumber(s.cells, locale.value),
    },
    {
      key: "area",
      icon: "mdi:vector-square",
      tone: "primary",
      label: "stats.area",
      value: `${formatNumber(s.areaKm2, locale.value, { maximumFractionDigits: 3 })} ${$t("units.km2")}`,
    },
    {
      key: "distance",
      icon: "mdi:map-marker-distance",
      tone: "success",
      label: "stats.distance",
      value: `${formatNumber(s.distanceKm, locale.value, { maximumFractionDigits: 2 })} ${$t("units.km")}`,
    },
    {
      key: "expeditions",
      icon: "mdi:walk",
      tone: "warning",
      label: "stats.expeditions",
      value: formatNumber(s.expeditions, locale.value),
    },
    {
      key: "discoveries",
      icon: "mdi:binoculars",
      tone: "secondary",
      label: "stats.discoveries",
      value: formatNumber(s.discoveries, locale.value),
    },
    {
      key: "coins",
      icon: "mdi:circle-multiple-outline",
      tone: "warning",
      label: "stats.coins",
      value: formatNumber(s.coins, locale.value),
    },
    {
      key: "activeDays",
      icon: "mdi:calendar-check-outline",
      tone: "success",
      label: "stats.activeDays",
      value: formatNumber(s.activeDays, locale.value),
    },
    {
      key: "streak",
      icon: "mdi:fire",
      tone: "secondary",
      label: "stats.streak",
      value: `${formatNumber(s.streakDays, locale.value)} ${$t("stats.days")}`,
    },
  ];
});

const achievementList = computed(() => {
  const unlocked = new Map(
    (achievements.value ?? []).map((item) => [item.code, item]),
  );
  return ACHIEVEMENTS.map((item) => ({
    code: item.code,
    unlocked: unlocked.has(item.code),
    unlocked_at: unlocked.get(item.code)?.unlocked_at,
  }));
});

onMounted(async () => {
  await realm.init();
  await realm.loadAchievements();
});
</script>

<style scoped lang="scss">
.page {
  padding: calc(18px + var(--app-safe-area-top, 0px)) 16px 26px;
  max-width: 760px;
  margin: 0 auto;
}

.state {
  padding: 40px 0;
  text-align: center;
  color: var(--text-muted);
}

.rank-card {
  padding: 20px 18px;
  border-radius: 4px;
  background: var(--bg-elevated);
  margin-bottom: 18px;
}

.rank-top {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
}

.rank-badge {
  width: 44px;
  height: 44px;
  border-radius: 3px;
  display: grid;
  place-items: center;
  color: var(--primary);
  background: transparent;
  border: 1.5px solid var(--primary);
  transform: rotate(-3deg);
}

.rank-info {
  flex: 1;
  min-width: 0;

  strong {
    display: block;
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.15;
    color: var(--text-primary);
  }
}

.rank-label {
  font-size: 0.74rem;
  color: var(--text-muted);
}

.rank-xp {
  text-align: end;

  b {
    display: block;
    color: var(--primary);
    font-size: 1.24rem;
    font-weight: 800;
    letter-spacing: -0.02em;
  }

  span {
    font-size: 0.68rem;
    color: var(--text-muted);
  }
}

.rank-next {
  margin: 10px 0 0;
  font-size: 0.75rem;
  color: var(--text-muted);
}

.tiles {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0;
  margin-bottom: 26px;
  border-radius: 4px;
  background: var(--bg-surface);
  overflow: hidden;

  @media (min-width: 620px) {
    grid-template-columns: repeat(4, 1fr);
  }
}

.tile {
  padding: 14px 16px;
  background: transparent;

  b {
    display: block;
    font-size: 1.3rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text-primary);
    line-height: 1.2;
  }

  span {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-top: 5px;
    font-size: 0.72rem;
    color: var(--text-muted);
  }
}

.section-title {
  margin: 0 0 10px;
  font-size: 1.06rem;
  font-weight: 700;
  color: var(--text-primary);
}

.achievements {
  display: grid;
  grid-template-columns: 1fr;
  gap: 0;

  @media (min-width: 620px) {
    grid-template-columns: repeat(2, 1fr);
    column-gap: 28px;
  }
}

.achievement {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 0;
  background: transparent;
  opacity: 0.45;

  &.unlocked {
    opacity: 1;
  }
}

.ach-icon {
  width: 30px;
  height: 30px;
  border-radius: 2px;
  display: grid;
  place-items: center;
  color: var(--text-muted);
  background: var(--bg-surface);
}

.achievement.unlocked .ach-icon {
  color: var(--primary);
  background: transparent;
  border: 1.5px solid var(--primary);
  transform: rotate(-3deg);
}

.ach-text {
  min-width: 0;

  strong {
    display: block;
    font-size: 0.88rem;
    color: var(--text-primary);
  }

  span {
    font-size: 0.7rem;
    color: var(--text-muted);
  }
}
</style>
