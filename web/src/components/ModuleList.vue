<script setup lang="ts">
import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { TopRight } from '@element-plus/icons-vue'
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
  <section class="rail-group" aria-labelledby="h-addons">
    <div class="group-head">
      <h2 id="h-addons" class="group-title">{{ t('modules.sectionTitle') }}</h2>
      <span class="group-meta">{{ t('modules.selectedRatio', { n: enabledCount, total: totalAddons }) }}</span>
    </div>

    <div class="toggle-list">
      <label
        v-for="d in optionalModules"
        :key="d.id"
        class="toggle-row"
        :class="{ on: form.modules.includes(d.id) }"
        :data-module-id="d.id"
      >
        <input
          type="checkbox"
          role="switch"
          class="sr-only"
          :checked="form.modules.includes(d.id)"
          @change="toggleModule(d.id)"
        />
        <span class="toggle-info">
          <span class="toggle-top">
            <span class="toggle-name">{{ modTitle(d) }}</span>
            <a
              v-if="d.docsUrl"
              class="row-doc"
              :href="d.docsUrl"
              target="_blank"
              rel="noopener"
              :aria-label="t('modules.docsAria', { name: modTitle(d) })"
              @click.stop
            >
              <span>{{ t('modules.docs') }}</span>
              <el-icon :size="11" aria-hidden="true"><TopRight /></el-icon>
            </a>
          </span>
          <span class="toggle-desc">{{ modDesc(d) }}</span>
        </span>
        <span class="switch" :class="{ on: form.modules.includes(d.id) }" aria-hidden="true" />
      </label>

      <!-- 附带移动端（mugsun-app）无框开关行 -->
      <div v-if="supportsAppAddon" class="addon-wrap">
        <label class="toggle-row last" :class="{ on: form.includeApp }" data-testid="include-app-toggle">
          <input
            v-model="form.includeApp"
            type="checkbox"
            role="switch"
            class="sr-only"
          />
          <span class="toggle-info">
            <span class="toggle-name">{{ t('app.addonTitle') }}</span>
            <span class="toggle-desc">{{ t('app.addonDesc') }}</span>
          </span>
          <span class="switch" :class="{ on: form.includeApp }" aria-hidden="true" />
        </label>

        <div v-if="form.includeApp" class="addon-body" data-testid="addon-app-form">
          <AppOptionsForm ref="appFormRef" :standalone="false" />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.rail-group {
  min-width: 0;
}

.group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.group-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  letter-spacing: 0.02em;
}

.group-meta {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.toggle-list {
  border-top: 1px solid var(--border);
}

.toggle-row {
  position: relative;
  padding: 7px 0;
  border-bottom: 1px solid var(--border-soft);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  cursor: pointer;
}

.toggle-row.last {
  border-bottom: 0;
}

.toggle-row:has(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
  border-radius: 4px;
}

.toggle-info {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.toggle-top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.toggle-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
  line-height: 1.4;
}

.row-doc {
  font-size: 12px;
  color: var(--text-3);
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-weight: 400;
  transition: color 0.14s;
}

.row-doc:hover {
  color: var(--brand-accent);
  text-decoration: underline;
}

.toggle-desc {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.4;
}

.switch {
  width: 32px;
  height: 18px;
  border-radius: 99px;
  background: var(--border-input);
  position: relative;
  flex: none;
  transition: background-color 0.15s;
}

.switch::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--switch-thumb-off);
  transition: transform 0.15s, background-color 0.15s;
}

.switch.on {
  background: var(--brand);
}

.switch.on::after {
  transform: translateX(14px);
  background: #ffffff;
}

.addon-body {
  margin: 4px 0 8px;
  padding: 12px;
  border-radius: 6px;
  background: var(--bg);
  border: 1px solid var(--border);
}
</style>
