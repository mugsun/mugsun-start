<script setup lang="ts">
import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { form, optionalModules, currentTypeMeta } from '@/lib/store'
import { loc } from '@/lib/l10n'
import AppOptionsForm from './AppOptionsForm.vue'
import type { OptionalModuleMeta } from '@/api'

const { t, te, locale } = useI18n()
const appFormRef = ref<InstanceType<typeof AppOptionsForm>>()

function modTitle(d: OptionalModuleMeta): string {
  const key = `modules.copy.${d.id}.title`
  return te(key) ? t(key) : loc(d.name, locale.value)
}

function modDesc(d: OptionalModuleMeta): string {
  const key = `modules.copy.${d.id}.desc`
  return te(key) ? t(key) : loc(d.description, locale.value)
}

function toggleModule(id: string) {
  if (form.modules.includes(id)) {
    form.modules = form.modules.filter((m) => m !== id)
  } else {
    form.modules = [...form.modules, id]
  }
}

const supportsAppAddon = computed(() => Boolean(currentTypeMeta.value?.supportsAppAddon))
const totalAddons = computed(() => optionalModules.value.length + (supportsAppAddon.value ? 1 : 0))
const enabledCount = computed(() => form.modules.length + (supportsAppAddon.value && form.includeApp ? 1 : 0))

async function validateAddon(): Promise<number> {
  if (!form.includeApp) return 0
  return (await appFormRef.value?.validateAll()) ?? 0
}

async function focusFirstAddonServerError(): Promise<boolean> {
  if (!form.includeApp) return false
  return (await appFormRef.value?.focusFirstServerError()) ?? false
}

defineExpose({ validateAddon, focusFirstAddonServerError })
</script>

<template>
  <section class="spec-sec" aria-labelledby="h-addons">
    <div class="sec-head">
      <span class="sec-label">
        <span class="sec-num" aria-hidden="true">04</span>
        <h2 id="h-addons" class="sec-title">{{ t('modules.sectionTitle') }}</h2>
      </span>
      <span class="sec-meta">{{ t('modules.selectedRatio', { n: enabledCount, total: totalAddons }) }}</span>
    </div>

    <div class="rule-list">
      <label
        v-for="d in optionalModules"
        :key="d.id"
        class="check-row"
        :class="{ 'is-checked': form.modules.includes(d.id) }"
        :data-module-id="d.id"
      >
        <input
          type="checkbox"
          class="sr-only"
          :checked="form.modules.includes(d.id)"
          @change="toggleModule(d.id)"
        />
        <span class="check-left">
          <span class="sq-check" :class="{ checked: form.modules.includes(d.id) }" aria-hidden="true">
            <svg
              v-if="form.modules.includes(d.id)"
              width="10"
              height="10"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="square"
            >
              <polyline points="2 6.5 4.8 9.2 10 3" />
            </svg>
          </span>
          <span class="row-name">{{ modTitle(d) }}</span>
          <span class="row-sub" :title="modDesc(d)">{{ modDesc(d) }}</span>
        </span>
        <a
          v-if="d.docsUrl"
          class="row-right row-doc"
          :href="d.docsUrl"
          target="_blank"
          rel="noopener"
          :aria-label="t('modules.docsAria', { name: modTitle(d) })"
          @click.stop
        >
          {{ d.id }} ↗
        </a>
        <span v-else class="row-right">{{ d.id }}</span>
      </label>

      <!-- 附带移动端（mugsun-app）无框锐利方块复选行 -->
      <div v-if="supportsAppAddon" class="addon-wrap">
        <label
          class="check-row"
          :class="{ 'is-checked': form.includeApp }"
          data-testid="include-app-toggle"
        >
          <input v-model="form.includeApp" type="checkbox" class="sr-only" />
          <span class="check-left">
            <span class="sq-check" :class="{ checked: form.includeApp }" aria-hidden="true">
              <svg
                v-if="form.includeApp"
                width="10"
                height="10"
                viewBox="0 0 12 12"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="square"
              >
                <polyline points="2 6.5 4.8 9.2 10 3" />
              </svg>
            </span>
            <span class="row-name">{{ t('app.addonTitle') }}</span>
            <span class="row-sub" :title="t('app.addonDesc')">{{ t('app.addonDesc') }}</span>
          </span>
          <span class="row-right">app</span>
        </label>

        <div v-if="form.includeApp" class="addon-body" data-testid="addon-app-form">
          <AppOptionsForm ref="appFormRef" :standalone="false" />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.spec-sec {
  min-width: 0;
}

.sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.sec-label {
  display: inline-flex;
  align-items: baseline;
  gap: 9px;
}

.sec-num {
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 500;
  color: var(--sun-pale);
  font-variant-numeric: tabular-nums;
}

.sec-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  letter-spacing: 0.02em;
}

.sec-meta {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
  font-variant-numeric: tabular-nums;
}

.rule-list {
  border-top: 1px solid var(--line);
}

.check-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
  cursor: pointer;
}

.check-row:has(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}

.check-left {
  display: grid;
  grid-template-columns: 14px 128px minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex: 1;
}

.sq-check {
  width: 14px;
  height: 14px;
  border-radius: 1px;
  border: 1.5px solid var(--line-2);
  background: transparent;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.12s, border-color 0.12s;
}

.check-row:hover .sq-check:not(.checked) {
  border-color: var(--ink);
}

.sq-check.checked {
  background: var(--ink);
  border-color: var(--ink);
  color: var(--bg);
}

.row-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.check-row.is-checked .row-name {
  font-weight: 600;
}

.row-sub {
  font-size: 12px;
  color: var(--faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-right {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
  white-space: nowrap;
  flex: none;
  font-variant-numeric: tabular-nums;
}

.row-doc {
  text-decoration: none;
  transition: color 0.14s;
}

.row-doc:hover {
  color: var(--ink);
  text-decoration: underline;
}

.check-row.is-checked .row-right {
  color: var(--sun-pale);
  font-weight: 500;
}

.addon-body {
  padding: 16px;
  background: var(--well);
  border-bottom: 1px solid var(--line);
}

@media (max-width: 639px) {
  .check-left {
    grid-template-columns: 14px minmax(0, 1fr);
    gap: 2px 10px;
  }
  .sq-check {
    grid-row: 1 / 3;
    align-self: start;
    margin-top: 3px;
  }
  .row-sub {
    grid-column: 2;
  }
}
</style>
