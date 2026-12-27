<script setup lang="ts">
import { ref, computed, nextTick } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { useI18n } from 'vue-i18n'
import { TopRight } from '@element-plus/icons-vue'
import { form, alwaysOnModules, optionalModules } from '@/lib/store'
import { loc } from '@/lib/l10n'
import { canCollapse, visibleAlwaysOn } from '@/lib/collapse'
import { moduleIcon } from './moduleIcons'

const { t, locale } = useI18n()
const L = (v: Parameters<typeof loc>[0]) => loc(v, locale.value)

const compact = useMediaQuery('(max-width: 1023px)')
const expanded = ref(false)
const collapsible = computed(() => canCollapse(alwaysOnModules.value.length, compact.value))
const shownAlwaysOn = computed(() => visibleAlwaysOn(alwaysOnModules.value, compact.value, expanded.value))
const toggleEl = ref<{ $el: HTMLElement } | null>(null)

async function toggle() {
  const el = toggleEl.value?.$el
  const before = el?.getBoundingClientRect().top
  const collapsing = expanded.value
  expanded.value = !expanded.value
  await nextTick()
  if (collapsing && el && before !== undefined) {
    const delta = el.getBoundingClientRect().top - before
    if (delta) window.scrollBy(0, delta)
  }
}
</script>

<template>
  <div class="modules">
    <section class="group" aria-labelledby="mg-1">
      <h3 id="mg-1" class="gt">{{ t('modules.optional') }}</h3>
      <el-checkbox-group v-model="form.modules" class="opt">
        <el-checkbox
          v-for="d in optionalModules"
          :key="d.id"
          :value="d.id"
          :data-module-id="d.id"
          class="mod-card"
          :class="{ on: form.modules.includes(d.id) }"
        >
          <span class="mc">
            <span class="mn">
              <el-icon :size="18" aria-hidden="true"><component :is="moduleIcon(d.icon)" /></el-icon>
              {{ L(d.name) }}
            </span>
            <span class="md" :title="L(d.description)">{{ L(d.description) }}</span>
          </span>
          <a
            v-if="d.docsUrl"
            class="doc"
            :href="d.docsUrl"
            target="_blank"
            rel="noopener"
            :aria-label="t('modules.docsAria', { name: L(d.name) })"
            @click.stop
          >
            {{ t('modules.docs') }}<el-icon :size="12" aria-hidden="true"><TopRight /></el-icon>
          </a>
        </el-checkbox>
      </el-checkbox-group>
    </section>

    <section class="group" aria-labelledby="mg-0">
      <h3 id="mg-0" class="gt">{{ t('modules.alwaysOn') }}</h3>
      <ul id="always-on-list" class="req">
        <li v-for="d in shownAlwaysOn" :key="d.id">
          <el-icon class="ri" :size="20" aria-hidden="true"><component :is="moduleIcon(d.icon)" /></el-icon>
          <div class="rt">
            <div class="rn">{{ L(d.name) }}</div>
            <div class="rd" :title="L(d.description)">{{ L(d.description) }}</div>
          </div>
          <el-tag type="info" effect="plain" round class="inc">{{ t('modules.included') }}</el-tag>
        </li>
      </ul>
      <el-button
        v-if="collapsible"
        ref="toggleEl"
        link
        type="primary"
        class="more"
        :aria-expanded="expanded"
        aria-controls="always-on-list"
        @click="toggle"
      >
        {{ expanded ? t('modules.showLess') : t('modules.showAll', { n: alwaysOnModules.length }) }}
      </el-button>
    </section>
  </div>
</template>

<style scoped>
.modules { display: flex; flex-direction: column; gap: 20px; }
.gt { font-size: 14px; font-weight: 600; margin: 0 0 12px; color: var(--el-text-color-primary); }
.req { list-style: none; margin: 0; padding: 4px 16px; background: var(--card-bg); border-radius: 12px; }
.req li { display: flex; align-items: center; gap: 12px; padding: 10px 0; }
.req li + li { border-top: 1px solid var(--el-border-color-lighter); }
.ri { color: var(--el-text-color-secondary); flex: none; }
.rt { flex: 1; min-width: 0; }
.rn { font-weight: 600; color: var(--el-text-color-primary); font-size: 14px; }
.rd { font-size: 12px; color: var(--el-text-color-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.inc { flex: none; }
.more { margin-top: 8px; padding: 4px 0; height: auto; }
.opt { display: flex; flex-direction: column; gap: 10px; }
.mod-card.el-checkbox {
  position: relative;
  width: 100%;
  box-sizing: border-box;
  height: auto;
  margin: 0;
  padding: 14px 16px 32px;
  border: 1px solid var(--el-border-color);
  border-radius: 12px;
  background: var(--card-bg);
  align-items: flex-start;
  white-space: normal;
}
.mod-card.el-checkbox:hover { border-color: var(--el-border-color-darker); }
.mod-card.on { border: 1.5px solid var(--sel-border); background: var(--brand-tint); padding: 13.5px 15.5px 31.5px; }
.mod-card.on:hover { border-color: var(--sel-border); }
.mod-card :deep(.el-checkbox__input) { margin-top: 3px; }
.mod-card :deep(.el-checkbox__inner) { width: 16px; height: 16px; }
.mod-card :deep(.el-checkbox__label) { padding-left: 12px; flex: 1; min-width: 0; white-space: normal; }
.mod-card:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
.mc { display: flex; flex-direction: column; gap: 4px; }
.mn { display: inline-flex; align-items: center; gap: 6px; font-size: 15px; font-weight: 600; color: var(--el-text-color-primary); line-height: 1.4; }
.md { font-size: 13px; line-height: 1.55; color: var(--el-text-color-secondary); font-weight: 400; }
.doc { position: absolute; right: 16px; bottom: 8px; font-size: 12px; color: var(--link); text-decoration: none; display: inline-flex; align-items: center; gap: 2px; font-weight: 400; }
.doc:hover { text-decoration: underline; }
.doc:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }
</style>
