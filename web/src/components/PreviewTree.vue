<script setup lang="ts">
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDebounceFn, useMediaQuery } from '@vueuse/core'
import { Folder, FolderOpened, Document, WarningFilled, View } from '@element-plus/icons-vue'
import {
  metaState,
  preview,
  previewState,
  previewError,
  loadPreview,
  previewCooldown,
  requestKey
} from '@/lib/store'
import { formatBytes } from '@/lib/l10n'
import { formDetails } from '@/lib/fieldErrors'
import { useCooldownView } from '@/lib/cooldown'
import type { PreviewNode } from '@/api'

const emit = defineEmits<{ explore: [path?: string] }>()
const { t } = useI18n()
const narrow = useMediaQuery('(max-width: 639px)')
const expanded = ref<string[]>([])
const highlight = ref(new Set<string>())
const live = ref('')
const tree = computed<PreviewNode[]>(() => preview.value?.tree ?? [])
const keyFiles = computed<string[]>(() => preview.value?.keyFiles ?? [])
let prevPaths: Set<string> | null = null
let hlTimer: ReturnType<typeof setTimeout> | undefined

const allPaths = (n: PreviewNode[], out: string[] = []) => {
  for (const x of n) {
    out.push(x.path)
    if (x.children) allPaths(x.children, out)
  }
  return out
}
const topDirs = (n: PreviewNode[], depth = 2): string[] =>
  depth <= 0 ? [] : n.filter((x) => x.type === 'dir').flatMap((x) => [x.path, ...topDirs(x.children ?? [], depth - 1)])

watch(preview, (p) => {
  if (!p) return
  const paths = allPaths(p.tree)
  if (prevPaths) {
    const added = paths.filter((x) => !prevPaths!.has(x))
    highlight.value = new Set(added)
    clearTimeout(hlTimer)
    if (added.length) hlTimer = setTimeout(() => (highlight.value = new Set()), 1500)
    live.value = t('preview.updated', { n: p.summary.fileCount })
  }
  const ancestors = [...highlight.value].flatMap((id) =>
    id
      .split('/')
      .slice(0, -1)
      .map((_, i, a) => a.slice(0, i + 1).join('/'))
  )
  prevPaths = new Set(paths)
  expanded.value = [...new Set([...topDirs(p.tree), ...ancestors])]
})

const debounced = useDebounceFn(loadPreview, 280)
watch(requestKey, () => {
  if (metaState.value === 'ready') debounced()
})
watch(
  metaState,
  (s) => {
    if (s === 'ready') {
      prevPaths = null
      void loadPreview()
    }
  },
  { immediate: true }
)

const showSkeleton = ref(false)
let skTimer: ReturnType<typeof setTimeout> | undefined
const waiting = computed(() => metaState.value === 'loading' || (previewState.value === 'loading' && !preview.value))
watch(
  waiting,
  (w) => {
    clearTimeout(skTimer)
    showSkeleton.value = false
    if (w) skTimer = setTimeout(() => (showSkeleton.value = true), 200)
  },
  { immediate: true }
)

const { limited, text: rateText, button: retryLabel } = useCooldownView(previewCooldown, previewError, live, t)
const retryIn = previewCooldown.remaining

const previewErrorText = computed(() => {
  if (limited.value) return rateText.value
  const code = previewError.value?.code
  if (code === 'INVALID_PARAMETER') {
    return formDetails(previewError.value?.details ?? []).length
      ? t('preview.invalid')
      : t('bar.invalidOther', { id: previewError.value?.requestId || '-' })
  }
  if (code === 'UNSUPPORTED_OPTION') return t('preview.unsupported')
  if (code === 'TEMPLATE_UNAVAILABLE') return t('preview.templateUnavailable')
  return t('preview.error')
})

function onNodeClick(data: PreviewNode) {
  if (data.type === 'file') emit('explore', data.path)
}

onBeforeUnmount(() => {
  clearTimeout(hlTimer)
  clearTimeout(skTimer)
})
</script>

<template>
  <section class="preview" aria-labelledby="pv-title">
    <div class="head">
      <div class="head-left">
        <h2 id="pv-title">{{ t('preview.title') }}</h2>
        <span v-if="preview && !waiting" class="count">
          {{ t('preview.files', { n: preview.summary.fileCount, size: formatBytes(preview.summary.estimatedZipBytes) }) }}
        </span>
      </div>
      <el-button
        size="small"
        :icon="View"
        :disabled="!preview"
        data-testid="open-explore-btn"
        @click="emit('explore', keyFiles[0])"
      >
        {{ t('preview.exploreBtn') }}
      </el-button>
    </div>

    <div v-if="keyFiles.length && !waiting" class="key-bar" role="group" :aria-label="t('preview.keyFilesLabel')">
      <span class="key-label">{{ t('preview.keyFilesLabel') }}:</span>
      <button
        v-for="kf in keyFiles"
        :key="kf"
        type="button"
        class="key-chip"
        :data-key-file="kf"
        @click="emit('explore', kf)"
      >
        {{ kf }}
      </button>
    </div>

    <div class="body" :style="{ height: narrow ? '300px' : '380px' }" :aria-busy="previewState === 'loading'">
      <template v-if="waiting">
        <el-skeleton v-if="showSkeleton" :rows="4" animated />
      </template>
      <div v-else-if="previewState === 'error' && !preview" class="perr" :role="limited ? undefined : 'alert'">
        <el-icon :size="28" class="err-icon" aria-hidden="true"><WarningFilled /></el-icon>
        <span>{{ previewErrorText }}</span>
        <span v-if="previewError?.requestId" class="rid">{{ t('preview.requestId', { id: previewError.requestId }) }}</span>
        <el-button size="small" :disabled="retryIn > 0" @click="loadPreview()">{{ retryIn > 0 ? retryLabel : t('modules.retry') }}</el-button>
      </div>
      <el-empty v-else-if="!tree.length" :description="t('preview.empty')" :image-size="64" />
      <el-tree
        v-else
        :key="expanded.join('|')"
        :data="tree"
        node-key="path"
        :default-expanded-keys="expanded"
        :props="{ label: 'name', children: 'children' }"
        highlight-current
        :expand-on-click-node="true"
        class="tree"
        :aria-label="t('preview.title')"
        @node-click="onNodeClick"
      >
        <template #default="{ node, data }">
          <span class="node" :class="{ hl: highlight.has(data.path), clickable: data.type === 'file' }">
            <el-icon class="ni" :class="{ dir: data.type === 'dir', key: data.keyFile }" aria-hidden="true">
              <Document v-if="data.type === 'file'" />
              <FolderOpened v-else-if="node.expanded" />
              <Folder v-else />
            </el-icon>
            <span class="nl">{{ data.name }}</span>
            <span v-if="data.childCount !== undefined && !data.children" class="cc">({{ data.childCount }})</span>
            <span v-if="data.keyFile" class="kf-tag">{{ t('preview.keyTag') }}</span>
            <span v-else-if="data.type === 'file' && data.previewable === false" class="bin-tag">{{ t('preview.binaryTag') }}</span>
          </span>
        </template>
      </el-tree>
    </div>

    <div class="foot">
      <p v-if="preview?.truncated" class="note">{{ t('preview.truncated') }}</p>
      <p v-else-if="previewState === 'error' && preview" class="note" :role="limited ? undefined : 'status'">
        {{ limited ? `${t('preview.stale')} ${rateText}` : t('preview.stale') }}
      </p>
      <p v-else-if="preview" class="note">{{ t('preview.clickHint') }}</p>
    </div>
    <div class="sr-only" aria-live="polite">{{ live }}</div>
  </section>
</template>

<style scoped>
.preview { background: var(--card-bg); border-radius: 12px; padding: 16px; }
.head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; gap: 12px; flex-wrap: wrap; }
.head-left { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
h2 { margin: 0; font-size: 16px; font-weight: 600; }
.count { font-size: 13px; color: var(--el-text-color-secondary); white-space: nowrap; }
.key-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.key-label { font-size: 12px; color: var(--el-text-color-secondary); }
.key-chip {
  font-family: var(--mono);
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color);
  background: var(--el-bg-color);
  color: var(--link);
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}
.key-chip:hover { border-color: var(--sel-border); background: var(--brand-tint); }
.body { overflow: auto; border-radius: 8px; background: var(--el-bg-color); border: 1px solid var(--el-border-color-lighter); padding: 8px; }
.tree { background: transparent; font-family: var(--mono); font-size: 13px; min-width: max-content; }
.tree :deep(.el-tree-node__content),
.tree :deep(.el-tree-node__label) { white-space: nowrap; overflow: visible; text-overflow: clip; }
.node { display: inline-flex; align-items: center; gap: 6px; padding: 0 6px; border-radius: 4px; transition: background-color 0.3s; }
.node.clickable:hover .nl { color: var(--link); text-decoration: underline; }
.node.hl { background: var(--brand-tint); }
.ni { color: var(--el-text-color-secondary); }
.ni.dir { color: var(--link); }
.ni.key { color: var(--link); }
.nl { white-space: nowrap; }
.kf-tag { font-family: var(--el-font-family); font-size: 10px; line-height: 15px; padding: 0 5px; border-radius: 4px; color: var(--link); background: var(--brand-tint); border: 1px solid var(--el-color-primary-light-5); }
.bin-tag { font-family: var(--el-font-family); font-size: 10px; line-height: 15px; padding: 0 5px; border-radius: 4px; color: var(--el-text-color-secondary); border: 1px solid var(--el-border-color); }
.err-icon { color: var(--el-color-danger); }
.cc { color: var(--el-text-color-secondary); margin-left: 4px; }
.perr { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; text-align: center; color: var(--el-text-color-regular); }
.perr .rid { font-size: 12px; color: var(--el-text-color-secondary); }
.foot { margin-top: 8px; }
.note { font-size: 12px; color: var(--el-text-color-secondary); margin: 0; }
</style>
