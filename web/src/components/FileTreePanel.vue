<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEventListener } from '@vueuse/core'
import type { TreeInstance } from 'element-plus'
import { Close, Document, Folder, FolderOpened, Search } from '@element-plus/icons-vue'
import { sortPreviewTree } from '@/lib/treeSort'
import type { PreviewNode } from '@/api'

const props = defineProps<{
  tree: PreviewNode[]
  selectedPath: string | null
  requestId?: string | null
}>()

const emit = defineEmits<{
  select: [path: string]
  close: []
}>()

const { t } = useI18n()
const filterText = ref('')
const treeRef = ref<TreeInstance>()
const treeHeadRef = ref<HTMLElement | null>(null)

function hasOpenOverlay(): boolean {
  if (document.querySelector('[data-testid="preset-menu"], [data-testid="always-on-detail"], [data-testid="planned-detail"]')) {
    return true
  }
  return Array.from(document.querySelectorAll<HTMLElement>('.el-overlay')).some(
    (el) => el.style.display !== 'none' && getComputedStyle(el).display !== 'none'
  )
}

useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || hasOpenOverlay()) return
  const active = document.activeElement
  if (active && treeHeadRef.value?.contains(active) && filterText.value !== '') {
    filterText.value = ''
    return
  }
  emit('close')
})

const sortedTree = computed(() => sortPreviewTree(props.tree))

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

const normalizedQuery = computed(() => filterText.value.trim().toLowerCase())
const filteredTree = computed(() => filterNodes(sortedTree.value, normalizedQuery.value))

const topDirPaths = (nodes: PreviewNode[], depth = 2): string[] =>
  depth <= 0
    ? []
    : nodes
        .filter((n) => n.type === 'dir' && !n.name.startsWith('.'))
        .flatMap((n) => [n.path, ...topDirPaths(n.children ?? [], depth - 1)])

const allDirPaths = (nodes: PreviewNode[], out: string[] = []): string[] => {
  for (const n of nodes) {
    if (n.type === 'dir') {
      out.push(n.path)
      if (n.children) allDirPaths(n.children, out)
    }
  }
  return out
}

const ancestorDirs = (filePath: string | null | undefined): string[] => {
  if (!filePath || !filePath.includes('/')) return []
  const segs = filePath.split('/').slice(0, -1)
  return segs.map((_, i) => segs.slice(0, i + 1).join('/'))
}

const defaultExpandedDirs = computed(() => {
  if (normalizedQuery.value) return allDirPaths(filteredTree.value)
  return [...new Set([...topDirPaths(filteredTree.value, 2), ...ancestorDirs(props.selectedPath)])]
})

const treeRenderKey = computed(() => `${props.requestId ?? 'none'}:${normalizedQuery.value}`)

function expandAncestorsFor(path: string) {
  const store = (treeRef.value as unknown as { store?: { nodesMap?: Record<string, { expand: () => void }> } })?.store
  const nodesMap = store?.nodesMap
  if (nodesMap) {
    for (const dir of ancestorDirs(path)) {
      nodesMap[dir]?.expand()
    }
  }
  treeRef.value?.setCurrentKey(path)
}

watch(
  () => props.selectedPath,
  (p) => {
    if (p) void nextTick(() => expandAncestorsFor(p))
  }
)

function onNodeClick(data: PreviewNode) {
  if (data.type === 'file') emit('select', data.path)
}
</script>

<template>
  <aside class="tree-pane" data-testid="studio-file-tree" :aria-label="t('studio.treeBtn')">
    <div ref="treeHeadRef" class="tree-head">
      <el-input
        v-model="filterText"
        size="small"
        clearable
        :prefix-icon="Search"
        :placeholder="t('studio.searchFilesPlaceholder')"
        data-testid="tree-search-input"
      />
      <button
        type="button"
        class="close-btn"
        :aria-label="t('studio.closeTree')"
        :title="t('studio.closeTree')"
        @click="emit('close')"
      >
        <el-icon :size="14" aria-hidden="true"><Close /></el-icon>
      </button>
    </div>

    <div class="tree-scroll">
      <el-tree
        ref="treeRef"
        :key="treeRenderKey"
        :data="filteredTree"
        node-key="path"
        :default-expanded-keys="defaultExpandedDirs"
        :current-node-key="selectedPath ?? undefined"
        :props="{ label: 'name', children: 'children' }"
        highlight-current
        :expand-on-click-node="true"
        class="etree"
        @node-click="onNodeClick"
      >
        <template #default="{ node, data }">
          <span
            class="enode"
            :class="{ selected: selectedPath === data.path, dotfile: data.name.startsWith('.') }"
            :title="data.path"
            :data-tree-path="data.path"
          >
            <el-icon class="eni" :class="{ dir: data.type === 'dir', key: data.keyFile }" aria-hidden="true">
              <Document v-if="data.type === 'file'" />
              <FolderOpened v-else-if="node.expanded" />
              <Folder v-else />
            </el-icon>
            <span class="enl">{{ data.name }}</span>
            <span v-if="data.childCount !== undefined && !data.children" class="ecc">({{ data.childCount }})</span>
            <span v-else-if="data.type === 'file' && data.previewable === false" class="ebin">{{ t('studio.binaryTag') }}</span>
          </span>
        </template>
      </el-tree>
    </div>
  </aside>
</template>

<style scoped>
.tree-pane {
  width: 264px;
  flex: none;
  display: flex;
  flex-direction: column;
  background: var(--bg-subtle);
  border-right: 1px solid var(--border);
  min-height: 0;
  overflow: hidden;
}

@media (max-width: 767px) {
  .tree-pane {
    width: 100%;
    border-right: 0;
  }
}

.tree-head {
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.close-btn {
  appearance: none;
  border: 0;
  background: transparent;
  width: 26px;
  height: 26px;
  border-radius: 5px;
  color: var(--text-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex: none;
}

.close-btn:hover {
  background: var(--bg-muted);
  color: var(--text-1);
}

.tree-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 6px 4px;
}

.etree {
  background: transparent;
  font-family: var(--mono);
  font-size: 12px;
  width: 100%;
}

.etree :deep(.el-tree-node__content) {
  height: 26px;
  padding-right: 12px;
  min-width: 0;
}

.etree :deep(.el-tree-node.is-current > .el-tree-node__content) {
  background-color: var(--brand-soft);
}

.enode {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 4px;
  overflow: hidden;
  color: var(--text-1);
}

.enl {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.enode.dotfile {
  color: var(--text-3);
}

.enode.selected .enl {
  color: var(--brand-accent);
  font-weight: 600;
}

.eni {
  color: var(--text-3);
  flex: none;
}

.eni.dir,
.eni.key {
  color: var(--brand-accent);
}

.ecc {
  font-size: 12px;
  color: var(--text-3);
}

.ebin {
  font-family: var(--sans);
  font-size: 12px;
  padding: 0 4px;
  border-radius: 3px;
  border: 1px solid var(--border);
  color: var(--text-3);
}
</style>
