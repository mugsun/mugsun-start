<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useClipboard, useMediaQuery } from '@vueuse/core'
import { ElMessage } from 'element-plus'
import { Document, DocumentCopy, Folder, FolderOpened, Search, WarningFilled } from '@element-plus/icons-vue'
import {
  preview,
  previewMatchesForm,
  previewFilePath,
  previewFileData,
  previewFileState,
  previewFileError,
  previewFileCooldown,
  loadPreview,
  loadPreviewFile
} from '@/lib/store'
import { formatBytes } from '@/lib/l10n'
import { useCooldownView } from '@/lib/cooldown'
import type { PreviewNode } from '@/api'

const props = defineProps<{ initialPath?: string | null }>()
const open = defineModel<boolean>({ required: true })
const { t } = useI18n()
const { copy } = useClipboard({ legacy: true })
const compact = useMediaQuery('(max-width: 767px)')
const activeMobilePane = ref<'tree' | 'code'>('tree')
const filterText = ref('')
const live = ref('')

const tree = computed<PreviewNode[]>(() => preview.value?.tree ?? [])
const keyFiles = computed<string[]>(() => preview.value?.keyFiles ?? [])

const filterNodes = (nodes: PreviewNode[], q: string): PreviewNode[] => {
  if (!q) return nodes
  const out: PreviewNode[] = []
  for (const n of nodes) {
    if (n.type === 'file') {
      if (n.path.toLowerCase().includes(q) || n.name.toLowerCase().includes(q)) out.push(n)
    } else {
      const children = filterNodes(n.children ?? [], q)
      if (children.length > 0 || n.path.toLowerCase().includes(q)) out.push({ ...n, children })
    }
  }
  return out
}

const filteredTree = computed(() => filterNodes(tree.value, filterText.value.trim().toLowerCase()))

const allDirPaths = (nodes: PreviewNode[], out: string[] = []): string[] => {
  for (const n of nodes) {
    if (n.type === 'dir') {
      out.push(n.path)
      if (n.children) allDirPaths(n.children, out)
    }
  }
  return out
}
const expandedDirs = computed(() => allDirPaths(filteredTree.value))

function firstPreviewablePath(nodes: PreviewNode[]): string | null {
  for (const n of nodes) {
    if (n.type === 'file' && n.previewable !== false) return n.path
    if (n.children) {
      const hit = firstPreviewablePath(n.children)
      if (hit) return hit
    }
  }
  return null
}

function selectFile(path: string) {
  if (compact.value) activeMobilePane.value = 'code'
  void loadPreviewFile(path)
}

function onNodeClick(data: PreviewNode) {
  if (data.type === 'file') selectFile(data.path)
}

watch(open, async (val) => {
  if (!val) return
  filterText.value = ''
  if (!preview.value || !previewMatchesForm.value) await loadPreview()
  const target = props.initialPath || keyFiles.value[0] || firstPreviewablePath(tree.value)
  if (target) selectFile(target)
  else activeMobilePane.value = 'tree'
})

watch(
  () => props.initialPath,
  (p) => {
    if (open.value && p) selectFile(p)
  }
)

const codeLines = computed<string[]>(() => {
  if (!previewFileData.value) return []
  const normalized = previewFileData.value.content.replace(/\r\n/g, '\n')
  return normalized.endsWith('\n') ? normalized.slice(0, -1).split('\n') : normalized.split('\n')
})

const { limited, text: rateText, button: retryLabel } = useCooldownView(previewFileCooldown, previewFileError, live, t)
const retryIn = previewFileCooldown.remaining

const fileErrorText = computed(() => {
  if (limited.value) return rateText.value
  const code = previewFileError.value?.code
  if (code === 'BINARY_FILE_NOT_PREVIEWABLE') return t('explore.binaryError')
  if (code === 'FILE_NOT_FOUND') return t('explore.notFound')
  return t('explore.loadError')
})

async function copyCode() {
  if (!previewFileData.value) return
  await copy(previewFileData.value.content)
  ElMessage.success(t('explore.copied'))
}
</script>

<template>
  <el-dialog
    v-model="open"
    :title="t('explore.title')"
    :width="compact ? '96%' : 'min(1140px, 92vw)'"
    :top="compact ? '2vh' : '4vh'"
    class="explore-dialog"
    append-to-body
    destroy-on-close
  >
    <div class="explore-shell" data-testid="explore-modal">
      <div v-if="keyFiles.length" class="quick-bar">
        <button
          v-for="kf in keyFiles"
          :key="kf"
          type="button"
          class="qchip"
          :class="{ active: previewFilePath === kf }"
          :data-explore-file="kf"
          @click="selectFile(kf)"
        >
          {{ kf }}
        </button>
      </div>

      <div v-if="compact" class="mobile-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="mtab"
          :class="{ active: activeMobilePane === 'tree' }"
          :aria-selected="activeMobilePane === 'tree'"
          @click="activeMobilePane = 'tree'"
        >
          {{ t('explore.treeTab') }}
        </button>
        <button
          type="button"
          role="tab"
          class="mtab"
          :class="{ active: activeMobilePane === 'code' }"
          :aria-selected="activeMobilePane === 'code'"
          @click="activeMobilePane = 'code'"
        >
          {{ t('explore.codeTab') }}
        </button>
      </div>

      <div class="split">
        <aside v-show="!compact || activeMobilePane === 'tree'" class="pane-tree">
          <el-input
            v-model="filterText"
            size="small"
            clearable
            :prefix-icon="Search"
            :placeholder="t('explore.searchPlaceholder')"
            class="search-in"
          />
          <div class="tree-scroll">
            <el-tree
              :key="expandedDirs.join('|')"
              :data="filteredTree"
              node-key="path"
              :default-expanded-keys="expandedDirs"
              :current-node-key="previewFilePath ?? undefined"
              :props="{ label: 'name', children: 'children' }"
              highlight-current
              :expand-on-click-node="true"
              class="etree"
              @node-click="onNodeClick"
            >
              <template #default="{ node, data }">
                <span class="enode" :class="{ selected: previewFilePath === data.path }" :data-tree-path="data.path">
                  <el-icon class="eni" :class="{ dir: data.type === 'dir', key: data.keyFile }" aria-hidden="true">
                    <Document v-if="data.type === 'file'" />
                    <FolderOpened v-else-if="node.expanded" />
                    <Folder v-else />
                  </el-icon>
                  <span class="enl">{{ data.name }}</span>
                  <span v-if="data.keyFile" class="ekey">{{ t('preview.keyTag') }}</span>
                  <span v-else-if="data.type === 'file' && data.previewable === false" class="ebin">{{ t('preview.binaryTag') }}</span>
                </span>
              </template>
            </el-tree>
          </div>
        </aside>

        <section v-show="!compact || activeMobilePane === 'code'" class="pane-code" aria-live="polite">
          <div class="code-head">
            <div class="file-meta">
              <code class="fpath" data-testid="explore-current-path">{{ previewFilePath || '—' }}</code>
              <span v-if="previewFileData?.language" class="lang-tag">{{ previewFileData.language }}</span>
              <span v-if="previewFileData" class="size-tag">
                {{ formatBytes(previewFileData.sizeBytes) }} · {{ t('explore.lines', { n: codeLines.length }) }}
              </span>
            </div>
            <el-button
              size="small"
              :icon="DocumentCopy"
              :disabled="!previewFileData"
              data-testid="copy-code-btn"
              @click="copyCode"
            >
              {{ t('explore.copyCode') }}
            </el-button>
          </div>

          <div v-if="previewFileData?.truncated" class="trunc-banner" role="status">
            {{ t('explore.truncatedBanner', { size: formatBytes(previewFileData.sizeBytes) }) }}
          </div>

          <div class="code-body" :aria-busy="previewFileState === 'loading'">
            <div v-if="previewFileState === 'loading'" class="code-loading">
              <el-skeleton :rows="8" animated />
            </div>

            <div v-else-if="previewFileState === 'error'" class="code-err" role="alert">
              <el-icon :size="28" class="err-icon" aria-hidden="true"><WarningFilled /></el-icon>
              <p>{{ fileErrorText }}</p>
              <span v-if="previewFileError?.requestId" class="rid">{{ t('preview.requestId', { id: previewFileError.requestId }) }}</span>
              <el-button
                v-if="previewFilePath && previewFileError?.code !== 'BINARY_FILE_NOT_PREVIEWABLE'"
                size="small"
                :disabled="retryIn > 0"
                @click="loadPreviewFile(previewFilePath)"
              >
                {{ retryIn > 0 ? retryLabel : t('modules.retry') }}
              </el-button>
            </div>

            <div v-else-if="previewFileState === 'ready' && previewFileData" class="code-scroll" tabindex="0" data-testid="explore-code-view">
              <table class="code-table" aria-label="Generated code">
                <tbody>
                  <tr v-for="(line, idx) in codeLines" :key="idx" class="code-row">
                    <td class="ln" aria-hidden="true">{{ idx + 1 }}</td>
                    <td class="lc">{{ line || ' ' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div v-else class="code-empty">
              <p>{{ t('explore.selectPrompt') }}</p>
            </div>
          </div>
        </section>
      </div>
      <div class="sr-only" aria-live="polite">{{ live }}</div>
    </div>
  </el-dialog>
</template>

<style scoped>
.explore-shell { display: flex; flex-direction: column; gap: 10px; }
.quick-bar { display: flex; flex-wrap: wrap; gap: 6px; }
.qchip {
  font-family: var(--mono);
  font-size: 12px;
  padding: 3px 9px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color);
  background: var(--card-bg);
  color: var(--el-text-color-regular);
  cursor: pointer;
}
.qchip:hover { border-color: var(--sel-border); color: var(--link); }
.qchip.active { border-color: var(--sel-border); background: var(--brand-tint); color: var(--link); font-weight: 600; }
.mobile-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.mtab {
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color);
  background: var(--card-bg);
  color: var(--el-text-color-regular);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}
.mtab.active { border-color: var(--sel-border); background: var(--brand-tint); color: var(--link); font-weight: 600; }
.split {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  gap: 12px;
  height: min(68vh, 620px);
}
@media (max-width: 767px) {
  .split { grid-template-columns: minmax(0, 1fr); height: 64vh; }
}
.pane-tree {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--card-bg);
  padding: 10px;
  min-height: 0;
}
.tree-scroll { flex: 1; overflow: auto; min-height: 0; }
.etree { background: transparent; font-family: var(--mono); font-size: 12px; min-width: max-content; }
.enode { display: inline-flex; align-items: center; gap: 5px; padding: 0 4px; border-radius: 4px; }
.enode.selected .enl { color: var(--link); font-weight: 600; }
.eni { color: var(--el-text-color-secondary); }
.eni.dir, .eni.key { color: var(--link); }
.ekey { font-family: var(--el-font-family); font-size: 10px; padding: 0 4px; border-radius: 3px; background: var(--brand-tint); color: var(--link); }
.ebin { font-family: var(--el-font-family); font-size: 10px; padding: 0 4px; border-radius: 3px; border: 1px solid var(--el-border-color); color: var(--el-text-color-secondary); }
.pane-code {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--code-bg);
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.code-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  background: var(--card-bg);
  border-bottom: 1px solid var(--el-border-color-lighter);
  flex-wrap: wrap;
}
.file-meta { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }
.fpath { font-family: var(--mono); font-size: 12px; font-weight: 600; color: var(--el-text-color-primary); word-break: break-all; }
.lang-tag { font-family: var(--mono); font-size: 11px; padding: 1px 6px; border-radius: 4px; background: var(--brand-tint); color: var(--link); }
.size-tag { font-size: 11px; color: var(--el-text-color-secondary); }
.trunc-banner {
  padding: 8px 12px;
  background: var(--warn-bg);
  border-bottom: 1px solid var(--warn-border);
  color: var(--warn-text);
  font-size: 12px;
}
.code-body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.code-loading { padding: 16px; }
.code-err, .code-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
  color: var(--el-text-color-secondary);
}
.code-err p, .code-empty p { margin: 0; max-width: 420px; }
.err-icon { color: var(--el-color-danger); }
.rid { font-size: 12px; color: var(--el-text-color-secondary); }
.code-scroll { flex: 1; overflow: auto; min-height: 0; padding: 8px 0; }
.code-table { border-collapse: collapse; width: 100%; font-family: var(--mono); font-size: 12.5px; line-height: 1.65; }
.code-row:hover { background: var(--code-line-hover); }
.ln {
  width: 1%;
  min-width: 40px;
  padding: 0 12px 0 10px;
  text-align: right;
  color: var(--code-gutter);
  user-select: none;
  vertical-align: top;
  border-right: 1px solid var(--el-border-color-lighter);
}
.lc { padding: 0 14px; white-space: pre; color: var(--el-text-color-primary); }
</style>
