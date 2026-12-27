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

function tagsFor(s: StarterMeta): Array<{ label: string; tone: 'warn' | 'neutral' }> {
  const tags: Array<{ label: string; tone: 'warn' | 'neutral' }> = []
  if (s.requiresDatabase) tags.push({ label: t('starters.tagDb'), tone: 'warn' })
  if (s.requiresRedis) tags.push({ label: t('starters.tagRedis'), tone: 'warn' })
  if (s.requiresNacos) tags.push({ label: t('starters.tagNacos'), tone: 'warn' })
  if (s.requiresWeb) tags.push({ label: t('starters.tagWeb'), tone: 'neutral' })
  if (s.scope === 'test') tags.push({ label: t('starters.tagTestScope'), tone: 'neutral' })
  if (s.defaultDisabled) tags.push({ label: t('starters.tagDefaultOff'), tone: 'neutral' })
  return tags
}
</script>

<template>
  <div class="starter-wrap">
    <div class="top-bar">
      <div class="top-text">
        <div class="sub">{{ t('starters.subtitle', { version: bomVersion }) }}</div>
      </div>
      <div class="top-actions">
        <span class="sel-count">{{ t('starters.selectedCount', { n: form.starters.length }) }}</span>
        <el-button link type="primary" size="small" @click="resetDefaultStarters">{{ t('starters.resetDefault') }}</el-button>
        <el-button link size="small" @click="clearStarters">{{ t('starters.clearAll') }}</el-button>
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
              </div>
              <code class="sa">{{ s.artifactId }}</code>
              <span class="sd">{{ L(s.description) }}</span>
              <div v-if="tagsFor(s).length" class="stags">
                <span v-for="tag in tagsFor(s)" :key="tag.label" class="stag" :class="tag.tone">{{ tag.label }}</span>
              </div>
              <span v-if="s.notes" class="snote">{{ L(s.notes) }}</span>
            </div>
          </el-checkbox>
        </div>
      </section>
    </el-checkbox-group>
  </div>
</template>

<style scoped>
.starter-wrap { display: flex; flex-direction: column; gap: 14px; }
.top-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.sub { font-size: 13px; color: var(--el-text-color-secondary); }
.top-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.sel-count { font-size: 12px; font-weight: 600; color: var(--link); background: var(--brand-tint); padding: 2px 8px; border-radius: 999px; }
.empty-note { margin: 0; padding: 10px 12px; border-radius: 8px; background: var(--info-bg); border: 1px solid var(--info-border); color: var(--info-text); font-size: 12px; }
.groups { display: flex; flex-direction: column; gap: 18px; width: 100%; }
.cat-title { font-size: 14px; font-weight: 600; margin: 0 0 10px; color: var(--el-text-color-primary); }
.starter-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
@media (max-width: 639px) { .starter-grid { grid-template-columns: minmax(0, 1fr); } }
.starter-card.el-checkbox {
  width: 100%;
  box-sizing: border-box;
  height: auto;
  margin: 0;
  padding: 12px 14px;
  border: 1px solid var(--el-border-color);
  border-radius: 10px;
  background: var(--card-bg);
  align-items: flex-start;
  white-space: normal;
}
.starter-card.el-checkbox:hover { border-color: var(--el-border-color-darker); }
.starter-card.on { border: 1.5px solid var(--sel-border); background: var(--brand-tint); padding: 11.5px 13.5px; }
.starter-card.on:hover { border-color: var(--sel-border); }
.starter-card :deep(.el-checkbox__input) { margin-top: 3px; }
.starter-card :deep(.el-checkbox__label) { padding-left: 10px; flex: 1; min-width: 0; white-space: normal; }
.starter-card:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
.sc { display: flex; flex-direction: column; gap: 4px; }
.sn { font-size: 14px; font-weight: 600; color: var(--el-text-color-primary); line-height: 1.35; }
.sa { font-family: var(--mono); font-size: 11px; color: var(--el-text-color-secondary); }
.sd { font-size: 12px; line-height: 1.5; color: var(--el-text-color-secondary); font-weight: 400; }
.stags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
.stag {
  font-size: 11px;
  line-height: 16px;
  padding: 0 6px;
  border-radius: 4px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
  color: var(--el-text-color-secondary);
}
.stag.warn { background: var(--warn-bg); border-color: var(--warn-border); color: var(--warn-text); }
.snote { font-size: 11px; line-height: 1.45; color: var(--el-text-color-secondary); opacity: 0.9; margin-top: 2px; }
</style>
