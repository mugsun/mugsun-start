<script setup lang="ts">
import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { TopRight, Cellphone, Check, ArrowDown, ArrowUp } from '@element-plus/icons-vue'
import { form, alwaysOnModules, optionalModules, currentTypeMeta } from '@/lib/store'
import { loc } from '@/lib/l10n'
import { moduleIcon } from './moduleIcons'
import AppOptionsForm from './AppOptionsForm.vue'
import type { AlwaysOnModuleMeta, OptionalModuleMeta } from '@/api'

const { t, te, locale } = useI18n()
const appFormRef = ref<InstanceType<typeof AppOptionsForm>>()
const showBuiltInDetail = ref(false)

function modTitle(d: OptionalModuleMeta): string {
  const key = `modules.copy.${d.id}.title`
  return te(key) ? t(key) : loc(d.name, locale.value)
}

function modDesc(d: OptionalModuleMeta): string {
  const key = `modules.copy.${d.id}.desc`
  return te(key) ? t(key) : loc(d.description, locale.value)
}

function alwaysOnShort(d: AlwaysOnModuleMeta): string {
  const key = `modules.alwaysOnShort.${d.id}`
  return te(key) ? t(key) : loc(d.name, locale.value)
}

const alwaysOnInline = computed(() => alwaysOnModules.value.map((d) => alwaysOnShort(d)).join(' · '))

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
  <section class="step-block" aria-labelledby="h-addons">
    <div class="step-head">
      <span class="step-num" aria-hidden="true">3</span>
      <h2 id="h-addons">{{ t('step.s3') }}</h2>
      <span class="step-hint">{{ t('step.s3Hint') }}</span>
    </div>

    <div class="addon-list">
      <el-checkbox-group v-model="form.modules" class="opt-group">
        <el-checkbox
          v-for="d in optionalModules"
          :key="d.id"
          :value="d.id"
          :data-module-id="d.id"
          class="mod-row"
          :class="{ on: form.modules.includes(d.id) }"
        >
          <div class="row-content">
            <div class="row-top">
              <span class="row-title-wrap">
                <el-icon class="row-ico" :size="16" aria-hidden="true"><component :is="moduleIcon(d.icon)" /></el-icon>
                <span class="row-title">{{ modTitle(d) }}</span>
              </span>
              <a
                v-if="d.docsUrl"
                class="row-doc"
                :href="d.docsUrl"
                target="_blank"
                rel="noopener"
                :aria-label="t('modules.docsAria', { name: modTitle(d) })"
                @click.stop
              >
                {{ t('modules.docs') }}<el-icon :size="11" aria-hidden="true"><TopRight /></el-icon>
              </a>
            </div>
            <span class="row-desc">{{ modDesc(d) }}</span>
          </div>
        </el-checkbox>
      </el-checkbox-group>

      <!-- 第 4 项：附带移动端（mugsun-app），视觉统一为一个轻量勾选行 -->
      <div
        v-if="currentTypeMeta?.supportsAppAddon"
        class="app-addon-box"
        :class="{ on: form.includeApp }"
      >
        <el-checkbox
          v-model="form.includeApp"
          class="mod-row addon-check"
          :class="{ on: form.includeApp }"
          data-testid="include-app-toggle"
        >
          <div class="row-content">
            <div class="row-top">
              <span class="row-title-wrap">
                <el-icon class="row-ico" :size="16" aria-hidden="true"><Cellphone /></el-icon>
                <span class="row-title">{{ t('app.addonTitle') }}</span>
              </span>
            </div>
            <span class="row-desc">{{ t('app.addonDesc') }}</span>
          </div>
        </el-checkbox>

        <div v-if="form.includeApp" class="addon-body" data-testid="addon-app-form">
          <AppOptionsForm ref="appFormRef" :standalone="false" />
        </div>
      </div>
    </div>

    <!-- 彻底替代 6 张灰色内置大卡片：一行可展开极简摘要条 -->
    <div v-if="alwaysOnModules.length" class="always-on-wrap">
      <div class="always-on-bar">
        <div class="always-on-summary">
          <el-icon class="ok-ico" :size="13" aria-hidden="true"><Check /></el-icon>
          <span class="ao-prefix">{{ t('modules.alwaysOnPrefix') }}</span>
          <span class="ao-names">{{ alwaysOnInline }}</span>
        </div>
        <button
          type="button"
          class="ao-toggle"
          data-testid="toggle-always-on"
          :aria-expanded="showBuiltInDetail"
          aria-controls="always-on-detail"
          @click="showBuiltInDetail = !showBuiltInDetail"
        >
          <span>{{ showBuiltInDetail ? t('modules.alwaysOnCollapse') : t('modules.alwaysOnDetails') }}</span>
          <el-icon :size="12" aria-hidden="true">
            <ArrowUp v-if="showBuiltInDetail" />
            <ArrowDown v-else />
          </el-icon>
        </button>
      </div>

      <ul v-if="showBuiltInDetail" id="always-on-detail" class="ao-grid" data-testid="always-on-detail">
        <li v-for="d in alwaysOnModules" :key="d.id" class="ao-item">
          <div class="ao-title">{{ loc(d.name, locale) }}</div>
          <div class="ao-desc">{{ loc(d.description, locale) }}</div>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.step-block { min-width: 0; }
.step-head { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; margin-bottom: 12px; }
.step-num {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--bg-subtle);
  border: 1px solid var(--border-default);
  color: var(--text-regular);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.step-head h2 { font-size: 15px; font-weight: 600; margin: 0; color: var(--text-primary); }
.step-hint { font-size: 12px; color: var(--text-muted); }

.addon-list { display: flex; flex-direction: column; gap: 8px; }
.opt-group { display: flex; flex-direction: column; gap: 8px; width: 100%; }

.mod-row.el-checkbox {
  position: relative;
  width: 100%;
  box-sizing: border-box;
  height: auto;
  margin: 0;
  padding: 11px 14px;
  border: 1px solid var(--border-default);
  border-radius: 8px;
  background: var(--bg-page);
  align-items: flex-start;
  white-space: normal;
  transition: border-color 0.15s, background-color 0.15s;
}
.mod-row.el-checkbox:hover { border-color: var(--border-strong); }
.mod-row.on {
  border: 1.5px solid var(--sel-border);
  background: var(--brand-tint);
  padding: 10.5px 13.5px;
}
.mod-row.on:hover { border-color: var(--sel-border); }
.mod-row :deep(.el-checkbox__input) { margin-top: 2px; }
.mod-row :deep(.el-checkbox__inner) { width: 15px; height: 15px; }
.mod-row :deep(.el-checkbox__label) { padding-left: 10px; flex: 1; min-width: 0; white-space: normal; }
.mod-row:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }

.row-content { display: flex; flex-direction: column; gap: 3px; width: 100%; }
.row-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.row-title-wrap { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.row-ico { color: var(--text-secondary); flex: none; }
.mod-row.on .row-ico { color: var(--link); }
.row-title { font-size: 13.5px; font-weight: 600; color: var(--text-primary); line-height: 1.35; }
.row-desc { font-size: 12px; line-height: 1.45; color: var(--text-secondary); font-weight: 400; }
.row-doc {
  font-size: 12px;
  color: var(--text-muted);
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-weight: 400;
  flex: none;
  transition: color 0.15s;
}
.row-doc:hover { color: var(--link); text-decoration: underline; }
.row-doc:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }

.app-addon-box {
  border-radius: 8px;
  border: 1px solid var(--border-default);
  background: var(--bg-page);
  transition: border-color 0.15s, background-color 0.15s;
}
.app-addon-box:hover { border-color: var(--border-strong); }
.app-addon-box.on {
  border: 1.5px solid var(--sel-border);
  background: var(--brand-tint);
}
.app-addon-box .addon-check.el-checkbox {
  border: 0;
  background: transparent;
  padding: 11px 14px;
}
.app-addon-box.on .addon-check.el-checkbox { padding: 10.5px 13.5px; }
.addon-body {
  margin: 0 14px 14px;
  padding: 14px;
  border-radius: 8px;
  background: var(--bg-page);
  border: 1px solid var(--border-subtle);
}

.always-on-wrap { margin-top: 14px; }
.always-on-bar {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary);
}
.always-on-summary { display: inline-flex; align-items: baseline; flex-wrap: wrap; gap: 4px; min-width: 0; flex: 1; }
.ok-ico { color: var(--ok-text); position: relative; top: 2px; flex: none; }
.ao-prefix { color: var(--text-muted); font-weight: 500; }
.ao-names { color: var(--text-secondary); }
.ao-toggle {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  color: var(--link);
  cursor: pointer;
  white-space: nowrap;
}
.ao-toggle:hover { text-decoration: underline; }
.ao-grid {
  list-style: none;
  margin: 10px 0 0;
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 16px;
}
@media (max-width: 639px) { .ao-grid { grid-template-columns: minmax(0, 1fr); } }
.ao-title { font-size: 12.5px; font-weight: 600; color: var(--text-primary); line-height: 1.35; }
.ao-desc { font-size: 11.5px; color: var(--text-secondary); line-height: 1.45; margin-top: 2px; }
</style>
