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
    return deps.length ? t('infra.metaStarterAuto', { deps: deps.join(' + ') }) : t('infra.metaOptional')
  }
  if (form.database === 'postgresql') return t('infra.metaPgRedis')
  if (form.database === 'mysql') return t('infra.metaMysqlRedis')
  return t('infra.metaExternalRedis')
})

function rowName(svc: InfraServiceMeta): string {
  const key = `infra.rowCopy.${svc.id}.name`
  return te(key) ? t(key) : loc(svc.shortLabel, locale.value)
}

function rowDesc(svc: InfraServiceMeta): string {
  const key = `infra.rowCopy.${svc.id}.desc`
  return te(key) ? t(key) : loc(svc.description, locale.value)
}

function rowPort(svc: InfraServiceMeta): string {
  const key = `infra.rowCopy.${svc.id}.port`
  if (te(key)) return t(key)
  if (svc.ports?.length) return `:${svc.ports[svc.ports.length - 1]}`
  return svc.badge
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
  <section v-if="visible" class="spec-sec" aria-labelledby="h-infra" data-testid="infra-selector">
    <div class="sec-head">
      <span class="sec-label">
        <span class="sec-num" aria-hidden="true">05</span>
        <h2 id="h-infra" class="sec-title">{{ t('infra.sectionTitle') }}</h2>
      </span>
      <span v-if="headerMeta" class="sec-meta">{{ headerMeta }}</span>
    </div>

    <!-- 关闭 Docker Compose 时收拢为静默发丝线单行提示 + 一键开启 -->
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

    <!-- 与 04 扩展模块完全同构的发丝线复选行 + 14px 锐利方块复选框，零药丸盒子 -->
    <div v-else class="rule-list">
      <label
        v-for="svc in applicableInfraServices"
        :key="svc.id"
        class="check-row"
        :class="{ 'is-checked': isSelected(svc.id) }"
        :data-infra-id="svc.id"
        :title="`${loc(svc.description, locale)} (${svc.ramHint})`"
      >
        <input
          type="checkbox"
          class="sr-only"
          :checked="isSelected(svc.id)"
          @change="toggleService(svc.id)"
        />
        <span class="check-left">
          <span class="sq-check" :class="{ checked: isSelected(svc.id) }" aria-hidden="true">
            <svg
              v-if="isSelected(svc.id)"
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
          <span class="row-name">{{ rowName(svc) }}</span>
          <span class="row-sub">{{ rowDesc(svc) }}</span>
        </span>
        <span class="row-right">{{ rowPort(svc) }}</span>
      </label>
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
  padding: 11px 0;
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

.check-row.is-checked .row-right {
  color: var(--sun-pale);
  font-weight: 500;
}

.compose-off-bar {
  padding: 11px 0;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
}

.compose-off-text {
  color: var(--faint);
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
  color: var(--sun-pale);
  cursor: pointer;
  white-space: nowrap;
  flex: none;
}

.compose-enable-btn:hover {
  text-decoration: underline;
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
