<template>
  <header class="page-head">
    <div class="head-text">
      <div v-if="icon" class="head-icon"><Icon :name="icon" size="21" /></div>
      <div>
        <h1>{{ title }}</h1>
        <p v-if="subtitle">{{ subtitle }}</p>
      </div>
    </div>
    <div v-if="$slots.actions" class="head-actions">
      <slot name="actions" />
    </div>
  </header>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: "" },
  icon: { type: String, default: "" },
});
</script>

<style scoped lang="scss">
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 22px;
}

.head-text {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  min-width: 0;

  h1 {
    margin: 0;
    font-size: 1.62rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1.15;
    color: var(--text-primary);
  }

  p {
    margin: 6px 0 0;
    max-width: 46ch;
    font-size: 0.84rem;
    line-height: 1.55;
    color: var(--text-sub);
  }
}

.head-icon {
  flex: 0 0 auto;
  width: 38px;
  height: 38px;
  margin-top: 2px;
  border-radius: 3px;
  display: grid;
  place-items: center;
  color: var(--primary);
  background: transparent;
  border: 1.5px solid var(--primary);
  transform: rotate(-3deg);
}

.head-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}
</style>
