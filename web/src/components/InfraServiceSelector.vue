<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  applicableInfraServices,
  currentTypeMeta,
  effectiveInfraServices,
  form,
  starters
} from '@/lib/store'
import { loc } from '@/lib/l10n'
import type { InfraServiceMeta } from '@/api'

const { t, te, locale } = useI18n()

const visible = computed(() => Boolean(currentTypeMeta.value?.supportsInfraServices && applicableInfraServices.value.length > 0))
const composeEnabled = computed(() => form.deliveryOptions.dockerCompose)

const headerMeta = computed(() => {
  if (!composeEnabled.value) return ''
  if (effectiveInfraServices.value.length > 0) {
    return t('infra.metaSelected', { n: effectiveInfraServices.value.length })
  }
  if (currentTypeMeta.value?.supportsStarters) {
    const picked = new Set(form.starters)
    const deps: string[] = []
    if (starters.value.some((s) => s.requiresDatabase && picked.has(s.id))) {
      deps.push(form.database === 'mysql' ? 'MySQL' : 'PG')
    }
    if (starters.value.some((s) => (s.requiresRedis || s.id === 'lock' || s.id === 'mq') && picked.has(s.id))) {
      deps.push('Redis')
    }
    return deps.length ? t('infra.metaStarterAuto', { deps: deps.join(' · ') }) : t('infra.metaOptional')
  }
  if (form.database === 'postgresql') return t('infra.metaPgRedis')
  if (form.database === 'mysql') return t('infra.metaMysqlRedis')
  return t('infra.metaExternalRedis')
})

function pillLabel(svc: InfraServiceMeta): string {
  const key = `infra.pillShort.${svc.id}`
  return te(key) ? t(key) : loc(svc.shortLabel, locale.value)
}

function showBadge(svc: InfraServiceMeta): boolean {
  return Boolean(svc.badge) && svc.badge.trim().toLowerCase() !== pillLabel(svc).trim().toLowerCase()
}

function isSelected(id: string): boolean {
  return form.infraServices.includes(id)
}

function toggleService(id: string) {
  if (isSelected(id)) {
    form.infraServices = form.infraServices.filter((x) => x !== id)
  } else {
    form.infraServices = [...form.infraServices, id]
  }
}
</script>

<template>
  <section v-if="visible" class="rail-group" aria-labelledby="h-infra" data-testid="infra-selector">
    <div class="group-head">
      <h2 id="h-infra" class="group-title">{{ t('infra.sectionTitle') }}</h2>
      <span v-if="headerMeta" class="group-meta">{{ headerMeta }}</span>
    </div>

    <!-- 关闭 Docker Compose 时收拢为静默单行提示 + 一键开启，避免死按钮 -->
    <div v-if="!composeEnabled" class="compose-off-bar" data-testid="infra-compose-off">
      <span class="compose-off-text">{{ t('infra.composeDisabled') }}</span>
      <button
        type="button"
        class="compose-enable-btn"
        data-testid="enable-compose-for-infra"
        @click="form.deliveryOptions.dockerCompose = true"
      >
        {{ t('infra.enableCompose') }}
      </button>
    </div>

    <!-- 紧凑 2×2 细边药丸组，激活态与数据库方言完全同构（1.5px 细蓝框 + 6px 蓝点，零底色灌满） -->
    <div v-else class="infra-grid">
      <button
        v-for="svc in applicableInfraServices"
        :key="svc.id"
        type="button"
        role="switch"
        class="infra-pill"
        :class="{ active: isSelected(svc.id) }"
        :aria-checked="isSelected(svc.id)"
        :data-infra-id="svc.id"
        :title="`${loc(svc.description, locale)} (${svc.ramHint})`"
        @click="toggleService(svc.id)"
      >
        <span class="pill-left">
          <span class="pill-dot" :class="{ active: isSelected(svc.id) }" aria-hidden="true" />
          <span class="pill-label">{{ pillLabel(svc) }}</span>
        </span>
        <span v-if="showBadge(svc)" class="pill-badge">{{ svc.badge }}</span>
      </button>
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
  margin-bottom: 7px;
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

.infra-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.infra-pill {
  appearance: none;
  height: 32px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-2);
  font-family: var(--sans);
  font-size: 13px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  cursor: pointer;
  min-width: 0;
  transition: border-color 0.14s, box-shadow 0.14s, color 0.14s;
}

.infra-pill:hover:not(.active) {
  border-color: var(--border-hover);
  color: var(--text-1);
}

.infra-pill.active {
  border-color: var(--brand-accent);
  box-shadow: inset 0 0 0 0.5px var(--brand-accent);
  color: var(--text-1);
}

.pill-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.pill-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  border: 1px solid var(--border-hover);
  background: transparent;
  flex: none;
  transition: background-color 0.14s, border-color 0.14s;
}

.pill-dot.active {
  border-color: var(--brand-accent);
  background: var(--brand-accent);
}

.pill-label {
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.infra-pill.active .pill-label {
  font-weight: 600;
}

.pill-badge {
  font-family: var(--mono);
  font-size: 12px;
  letter-spacing: -0.02em;
  color: var(--text-3);
  white-space: nowrap;
  flex: none;
}

.compose-off-bar {
  padding: 7px 10px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
}

.compose-off-text {
  color: var(--text-3);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.compose-enable-btn {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 600;
  color: var(--brand-accent);
  cursor: pointer;
  white-space: nowrap;
  flex: none;
}

.compose-enable-btn:hover {
  text-decoration: underline;
}
</style>
