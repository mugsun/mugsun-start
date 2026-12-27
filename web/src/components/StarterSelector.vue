<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { form, metadata, starterCategories, starters, resetDefaultStarters, clearStarters } from '@/lib/store'
import { loc } from '@/lib/l10n'
import type { StarterMeta } from '@/api'

const { t, locale } = useI18n()
const L = (v: Parameters<typeof loc>[0]) => loc(v, locale.value)

const bomVersion = computed(() => metadata.value?.platform.mugsunCoreVersion ?? '1.0.0')

const grouped = computed(() =>
  starterCategories.value
    .map((cat) => ({
      id: cat.id,
      name: L(cat.name),
      items: starters.value.filter((s) => s.category === cat.id)
    }))
    .filter((g) => g.items.length > 0)
)

/** 每张卡最多展示 1 个轻量文字依赖标，避免彩色药丸堆叠 */
function primaryTag(s: StarterMeta): { label: string; tip: string; warn: boolean } | null {
  if (s.requiresDatabase) return { label: t('starters.tagDbShort'), tip: t('starters.tagDbTip'), warn: true }
  if (s.requiresRedis) return { label: t('starters.tagRedisShort'), tip: t('starters.tagRedisTip'), warn: true }
  if (s.requiresNacos) return { label: t('starters.tagNacosShort'), tip: t('starters.tagNacosTip'), warn: true }
  if (s.scope === 'test') return { label: t('starters.tagTestShort'), tip: t('starters.tagTestTip'), warn: false }
  return null
}
</script>

<template>
  <section class="step-block" aria-labelledby="h-starters">
    <div class="step-head">
      <div class="head-left">
        <span class="step-num" aria-hidden="true">3</span>
        <h2 id="h-starters">{{ t('step.s3Starters') }}</h2>
        <span class="bom-note">{{ t('starters.subtitle', { version: bomVersion }) }}</span>
      </div>
      <div class="top-actions">
        <span class="sel-count">{{ t('starters.selectedCount', { n: form.starters.length }) }}</span>
        <span class="dot" aria-hidden="true">·</span>
        <button type="button" class="text-action" @click="resetDefaultStarters">{{ t('starters.resetDefault') }}</button>
        <span class="dot" aria-hidden="true">·</span>
        <button type="button" class="text-action muted" @click="clearStarters">{{ t('starters.clearAll') }}</button>
      </div>
    </div>

    <p v-if="form.starters.length === 0" class="empty-note">{{ t('starters.emptyHint') }}</p>

    <el-checkbox-group v-model="form.starters" class="groups">
      <section v-for="group in grouped" :key="group.id" class="cat-group" :aria-labelledby="`st-cat-${group.id}`">
        <h3 :id="`st-cat-${group.id}`" class="cat-title">{{ group.name }}</h3>
        <div class="starter-grid">
          <el-checkbox
            v-for="s in group.items"
            :key="s.id"
            :value="s.id"
            :data-starter-id="s.id"
            class="starter-card"
            :class="{ on: form.starters.includes(s.id) }"
          >
            <div class="sc">
              <div class="sn-row">
                <span class="sn">{{ L(s.name) }}</span>
                <span
                  v-if="primaryTag(s)"
                  class="stag"
                  :class="{ warn: primaryTag(s)!.warn }"
                  :title="primaryTag(s)!.tip"
                >
                  {{ primaryTag(s)!.label }}
                </span>
              </div>
              <code class="sa">{{ s.artifactId }}</code>
              <span class="sd">{{ L(s.description) }}</span>
            </div>
          </el-checkbox>
        </div>
      </section>
    </el-checkbox-group>
  </section>
</template>

<style scoped>
.step-block { min-width: 0; display: flex; flex-direction: column; gap: 14px; }
.step-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.head-left { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.step-num {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--bg-subtle);
  border: 1px solid var(--border-default);
  color: var(--text-regular);
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.step-head h2 { font-size: 15px; font-weight: 600; margin: 0; color: var(--text-primary); }
.bom-note { font-family: var(--mono); font-size: 11.5px; color: var(--text-muted); }
.top-actions { display: flex; align-items: center; gap: 6px; font-size: 12px; }
.sel-count { color: var(--text-secondary); font-variant-numeric: tabular-nums; font-weight: 500; }
.dot { color: var(--border-strong); }
.text-action {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  color: var(--link);
  cursor: pointer;
}
.text-action.muted { color: var(--text-secondary); font-weight: 400; }
.text-action:hover { text-decoration: underline; }
.empty-note {
  margin: 0;
  padding: 9px 12px;
  border-radius: 8px;
  background: var(--info-bg);
  border: 1px solid var(--info-border);
  color: var(--info-text);
  font-size: 12px;
}
.groups { display: flex; flex-direction: column; gap: 16px; width: 100%; }
.cat-title { font-size: 12.5px; font-weight: 600; margin: 0 0 8px; color: var(--text-secondary); }
.starter-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
@media (max-width: 639px) { .starter-grid { grid-template-columns: minmax(0, 1fr); } }
.starter-card.el-checkbox {
  width: 100%;
  box-sizing: border-box;
  height: auto;
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--border-default);
  border-radius: 8px;
  background: var(--bg-page);
  align-items: flex-start;
  white-space: normal;
  transition: border-color 0.15s, background-color 0.15s;
}
.starter-card.el-checkbox:hover { border-color: var(--border-strong); }
.starter-card.on {
  border: 1.5px solid var(--sel-border);
  background: var(--brand-tint);
  padding: 9.5px 11.5px;
}
.starter-card.on:hover { border-color: var(--sel-border); }
.starter-card :deep(.el-checkbox__input) { margin-top: 2px; }
.starter-card :deep(.el-checkbox__inner) { width: 15px; height: 15px; }
.starter-card :deep(.el-checkbox__label) { padding-left: 9px; flex: 1; min-width: 0; white-space: normal; }
.starter-card:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
.sc { display: flex; flex-direction: column; gap: 3px; width: 100%; }
.sn-row { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; }
.sn { font-size: 13px; font-weight: 600; color: var(--text-primary); line-height: 1.35; }
.stag { font-size: 11px; color: var(--text-muted); font-weight: 500; flex: none; }
.stag.warn { color: var(--warn-text); }
.sa { font-family: var(--mono); font-size: 11px; color: var(--text-muted); }
.sd { font-size: 12px; line-height: 1.45; color: var(--text-secondary); font-weight: 400; }
</style>
