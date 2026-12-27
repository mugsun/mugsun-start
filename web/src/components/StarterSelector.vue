<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEventListener } from '@vueuse/core'
import { Search, InfoFilled } from '@element-plus/icons-vue'
import { form, starterCategories, starters, resetDefaultStarters, clearStarters } from '@/lib/store'
import { loc } from '@/lib/l10n'
import type { StarterMeta } from '@/api'

const { t, te, locale } = useI18n()
const query = ref('')
const activeCategory = ref<string>('all')
const expandedInfoId = ref<string | null>(null)

const L = (v: Parameters<typeof loc>[0]) => loc(v, locale.value)

function categoryShortName(id: string, fallback: Parameters<typeof loc>[0]): string {
  const key = `starters.catShort.${id}`
  return te(key) ? t(key) : L(fallback)
}

function starterTitle(s: StarterMeta): string {
  const key = `starters.titleShort.${s.id}`
  return te(key) ? t(key) : L(s.name)
}

function starterShortDesc(s: StarterMeta): string {
  const key = `starters.short.${s.id}`
  return te(key) ? t(key) : L(s.description)
}

function primaryTag(s: StarterMeta): { label: string; tip: string; warn: boolean } | null {
  if (s.requiresDatabase) return { label: t('starters.tagDbShort'), tip: t('starters.tagDbTip'), warn: true }
  if (s.requiresRedis) return { label: t('starters.tagRedisShort'), tip: t('starters.tagRedisTip'), warn: true }
  if (s.requiresNacos) return { label: t('starters.tagNacosShort'), tip: t('starters.tagNacosTip'), warn: true }
  if (s.scope === 'test') return { label: t('starters.tagTestShort'), tip: t('starters.tagTestTip'), warn: false }
  return null
}

const filteredStarters = computed(() => {
  const q = query.value.trim().toLowerCase()
  return starters.value.filter((s) => {
    if (activeCategory.value !== 'all' && s.category !== activeCategory.value) return false
    if (!q) return true
    const hay = `${s.id} ${s.artifactId} ${starterTitle(s)} ${L(s.name)} ${starterShortDesc(s)} ${L(s.description)}`.toLowerCase()
    return hay.includes(q)
  })
})

function toggleStarter(id: string) {
  if (form.starters.includes(id)) {
    form.starters = form.starters.filter((x) => x !== id)
  } else {
    form.starters = [...form.starters, id]
  }
}

function toggleInfo(id: string) {
  expandedInfoId.value = expandedInfoId.value === id ? null : id
}

useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (e.key === 'Escape' && expandedInfoId.value) {
    expandedInfoId.value = null
  }
})
</script>

<template>
  <section class="rail-group" aria-labelledby="h-starters">
    <div class="group-head">
      <h2 id="h-starters" class="group-title">{{ t('starters.sectionTitle') }}</h2>
      <div class="top-actions">
        <span class="group-meta">{{ t('starters.selectedRatio', { n: form.starters.length, total: starters.length }) }}</span>
        <span class="sep" aria-hidden="true">·</span>
        <button type="button" class="text-action" @click="resetDefaultStarters">{{ t('starters.resetDefault') }}</button>
        <span class="sep" aria-hidden="true">·</span>
        <button type="button" class="text-action muted" @click="clearStarters">{{ t('starters.clearAll') }}</button>
      </div>
    </div>

    <div class="search-row">
      <el-input
        v-model="query"
        size="small"
        clearable
        :prefix-icon="Search"
        :placeholder="t('starters.searchPlaceholder')"
        data-testid="starter-search-input"
      />
    </div>

    <div class="cat-pills" role="tablist" :aria-label="t('starters.sectionTitle')">
      <button
        type="button"
        role="tab"
        class="cat-pill"
        :class="{ active: activeCategory === 'all' }"
        :aria-selected="activeCategory === 'all'"
        data-testid="starter-cat-all"
        @click="activeCategory = 'all'"
      >
        {{ t('starters.allCategories') }}
      </button>
      <button
        v-for="cat in starterCategories"
        :key="cat.id"
        type="button"
        role="tab"
        class="cat-pill"
        :class="{ active: activeCategory === cat.id }"
        :aria-selected="activeCategory === cat.id"
        :data-testid="`starter-cat-${cat.id}`"
        @click="activeCategory = cat.id"
      >
        {{ categoryShortName(cat.id, cat.name) }}
      </button>
    </div>

    <p v-if="form.starters.length === 0" class="empty-note">{{ t('starters.emptyHint') }}</p>

    <div v-if="filteredStarters.length === 0" class="no-match">{{ t('starters.noMatch') }}</div>

    <!-- 单列无框发丝线开关列表：零孤儿网格空位 -->
    <div v-else class="starter-list">
      <div v-for="s in filteredStarters" :key="s.id" class="starter-item">
        <label
          class="toggle-row"
          :class="{ on: form.starters.includes(s.id) }"
          :title="`${s.artifactId} — ${L(s.description)}`"
          :data-starter-id="s.id"
        >
          <input
            type="checkbox"
            role="switch"
            class="sr-only"
            :checked="form.starters.includes(s.id)"
            @change="toggleStarter(s.id)"
          />
          <span class="toggle-info">
            <span class="toggle-top">
              <span class="toggle-name">{{ starterTitle(s) }}</span>
              <span
                v-if="primaryTag(s)"
                class="stag"
                :class="{ warn: primaryTag(s)!.warn }"
                :title="primaryTag(s)!.tip"
              >
                {{ primaryTag(s)!.label }}
              </span>
              <button
                type="button"
                class="info-btn"
                :aria-expanded="expandedInfoId === s.id"
                :aria-label="L(s.name)"
                @click.prevent.stop="toggleInfo(s.id)"
              >
                <el-icon :size="12" aria-hidden="true"><InfoFilled /></el-icon>
              </button>
            </span>
            <span class="toggle-desc">{{ starterShortDesc(s) }}</span>
          </span>
          <span class="switch" :class="{ on: form.starters.includes(s.id) }" aria-hidden="true" />
        </label>

        <div v-if="expandedInfoId === s.id" class="starter-detail">
          <code class="detail-art">{{ s.groupId }}:{{ s.artifactId }}</code>
          <p class="detail-desc">{{ L(s.description) }}</p>
          <p v-if="s.notes" class="detail-note">{{ L(s.notes) }}</p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.rail-group {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.group-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  letter-spacing: 0.02em;
}

.top-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.group-meta {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.sep {
  color: var(--border-hover);
}

.text-action {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  color: var(--brand-accent);
  cursor: pointer;
}

.text-action.muted {
  color: var(--text-3);
  font-weight: 400;
}

.text-action:hover {
  text-decoration: underline;
}

.search-row :deep(.el-input__wrapper) {
  min-height: 32px;
}

.cat-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.cat-pill {
  appearance: none;
  height: 26px;
  padding: 0 9px;
  border-radius: 5px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-2);
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.14s, color 0.14s, background-color 0.14s;
}

.cat-pill:hover:not(.active) {
  border-color: var(--border-hover);
  color: var(--text-1);
}

.cat-pill.active {
  background: var(--bg-muted);
  border-color: var(--border-input);
  color: var(--text-1);
  font-weight: 600;
}

.empty-note {
  margin: 0;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--info-bg);
  border: 1px solid var(--info-border);
  color: var(--info-text);
  font-size: 12px;
  line-height: 1.45;
}

.no-match {
  padding: 14px 0;
  font-size: 12px;
  color: var(--text-3);
  text-align: center;
}

.starter-list {
  border-top: 1px solid var(--border);
}

.starter-item {
  border-bottom: 1px solid var(--border-soft);
}

.starter-item:last-child {
  border-bottom: 0;
}

.toggle-row {
  position: relative;
  padding: 8px 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  cursor: pointer;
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
  gap: 6px;
}

.toggle-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
  line-height: 1.35;
}

.stag {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.2;
}

.stag.warn {
  color: var(--warn-text);
}

.info-btn {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 2px;
  color: var(--text-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border-radius: 4px;
}

.info-btn:hover {
  color: var(--text-1);
}

.toggle-desc {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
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

.starter-detail {
  margin: 0 0 8px;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg);
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.detail-art {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-2);
}

.detail-desc {
  margin: 0;
  color: var(--text-2);
  line-height: 1.45;
}

.detail-note {
  margin: 0;
  color: var(--text-3);
  line-height: 1.45;
}
</style>
