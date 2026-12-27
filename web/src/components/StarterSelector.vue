<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEventListener } from '@vueuse/core'
import { InfoFilled } from '@element-plus/icons-vue'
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
  if (e.key === 'Escape' && expandedInfoId.value && !document.querySelector('[data-testid="inspector-modal"]')) {
    expandedInfoId.value = null
  }
})
</script>

<template>
  <section class="spec-sec" aria-labelledby="h-starters">
    <div class="sec-head">
      <span class="sec-label">
        <span class="sec-num" aria-hidden="true">04</span>
        <h2 id="h-starters" class="sec-title">{{ t('starters.sectionTitle') }}</h2>
      </span>
      <div class="top-actions">
        <span class="sec-meta">{{ t('starters.selectedRatio', { n: form.starters.length, total: starters.length }) }}</span>
        <span class="sep" aria-hidden="true">·</span>
        <button type="button" class="text-action" @click="resetDefaultStarters">{{ t('starters.resetDefault') }}</button>
        <span class="sep" aria-hidden="true">·</span>
        <button type="button" class="text-action muted" @click="clearStarters">{{ t('starters.clearAll') }}</button>
      </div>
    </div>

    <!-- 建筑底线搜索框 -->
    <div class="search-row">
      <el-input
        v-model="query"
        clearable
        :placeholder="t('starters.searchPlaceholder')"
        data-testid="starter-search-input"
      />
    </div>

    <!-- 纯排版分类索引（零药丸盒，激活态仅 2px 日出琥珀下划线） -->
    <div class="cat-bar" role="tablist" :aria-label="t('starters.sectionTitle')">
      <button
        type="button"
        role="tab"
        class="cat-link"
        :class="{ active: activeCategory === 'all' }"
        :aria-selected="activeCategory === 'all'"
        data-testid="starter-cat-all"
        @click="activeCategory = 'all'"
      >
        {{ t('starters.allCategories') }}
      </button>
      <template v-for="cat in starterCategories" :key="cat.id">
        <span class="cat-slash" aria-hidden="true">/</span>
        <button
          type="button"
          role="tab"
          class="cat-link"
          :class="{ active: activeCategory === cat.id }"
          :aria-selected="activeCategory === cat.id"
          :data-testid="`starter-cat-${cat.id}`"
          @click="activeCategory = cat.id"
        >
          {{ categoryShortName(cat.id, cat.name) }}
        </button>
      </template>
    </div>

    <p v-if="form.starters.length === 0" class="empty-note">{{ t('starters.emptyHint') }}</p>

    <div v-if="filteredStarters.length === 0" class="no-match">{{ t('starters.noMatch') }}</div>

    <!-- 单列无框发丝线锐利方块复选列表 -->
    <div v-else class="starter-list">
      <div v-for="s in filteredStarters" :key="s.id" class="starter-item">
        <label
          class="check-row"
          :class="{ 'is-checked': form.starters.includes(s.id) }"
          :title="`${s.artifactId} — ${L(s.description)}`"
          :data-starter-id="s.id"
        >
          <input
            type="checkbox"
            class="sr-only"
            :checked="form.starters.includes(s.id)"
            @change="toggleStarter(s.id)"
          />
          <span class="check-left">
            <span class="sq-check" :class="{ checked: form.starters.includes(s.id) }" aria-hidden="true">
              <svg
                v-if="form.starters.includes(s.id)"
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
            <span class="row-name">{{ starterTitle(s) }}</span>
            <span class="row-sub">{{ starterShortDesc(s) }}</span>
          </span>
          <span class="row-right-group">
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
.spec-sec {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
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

.top-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.sec-meta {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
  font-variant-numeric: tabular-nums;
}

.sep {
  color: var(--line-2);
}

.text-action {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  color: var(--sun-pale);
  cursor: pointer;
}

.text-action.muted {
  color: var(--faint);
  font-weight: 400;
}

.text-action:hover {
  text-decoration: underline;
}

.search-row :deep(.el-input__inner) {
  font-family: var(--mono);
  font-size: 13px;
}

.cat-bar {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 12px;
  border-bottom: 1px solid var(--line);
}

.cat-link {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0 0 8px;
  border-bottom: 2px solid transparent;
  font-family: var(--sans);
  font-size: 13px;
  font-weight: 400;
  color: var(--mute);
  cursor: pointer;
  margin-bottom: -1px;
  transition: color 0.14s, border-color 0.14s;
}

.cat-link:hover:not(.active) {
  color: var(--ink);
}

.cat-link.active {
  color: var(--ink);
  font-weight: 600;
  border-bottom-color: var(--sun-pale);
}

.cat-slash {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--line-2);
  user-select: none;
}

.empty-note {
  margin: 0;
  padding: 8px 12px;
  border-left: 2px solid var(--accent-rule);
  background: var(--well);
  color: var(--mute);
  font-size: 12px;
  line-height: 1.45;
}

.no-match {
  padding: 18px 0;
  font-size: 12px;
  color: var(--faint);
  text-align: center;
}

.starter-list {
  max-height: 460px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.starter-item {
  border-bottom: 1px solid var(--line);
}

.check-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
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
  font-size: 13px;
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

.row-right-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.stag {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--faint);
}

.stag.warn {
  color: var(--sun-pale);
}

.info-btn {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 2px;
  color: var(--faint);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.info-btn:hover {
  color: var(--ink);
}

.starter-detail {
  margin: 0 0 10px;
  padding: 10px 12px;
  background: var(--well);
  border-left: 2px solid var(--accent-rule);
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.detail-art {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--ink);
}

.detail-desc {
  margin: 0;
  color: var(--mute);
  line-height: 1.45;
}

.detail-note {
  margin: 0;
  color: var(--faint);
  line-height: 1.45;
}

@media (max-width: 639px) {
  .starter-list {
    max-height: none;
  }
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
