<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { TreeInstance } from 'element-plus'
import { sortPreviewTree } from '@/lib/treeSort'
import type { PreviewNode } from '@/api'

const props = withDefaults(
  defineProps<{
    tree: PreviewNode[]
    selectedPath: string | null
    requestId?: string | null
    query?: string
  }>(),
  { requestId: null, query: '' }
)

const emit = defineEmits<{
  select: [path: string]
}>()

const { t } = useI18n()
const treeRef = ref<TreeInstance>()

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

const normalizedQuery = computed(() => props.query.trim().toLowerCase())
const filteredTree = computed(() => filterNodes(sortedTree.value, normalizedQuery.value))

const topDirPaths = (nodes: PreviewNode[], depth = 1): string[] =>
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
  return [...new Set([...topDirPaths(filteredTree.value, 1), ...ancestorDirs(props.selectedPath)])]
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
  <div class="tree-scroll" data-testid="studio-file-tree" :aria-label="t('studio.treeBtn')">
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
          :class="{ selected: selectedPath === data.path, dir: data.type === 'dir', dotfile: data.name.startsWith('.') }"
          :title="data.path"
          :data-tree-path="data.path"
        >
          <span class="enl">
            <template v-if="data.type === 'dir'">{{ node.expanded ? '▾' : '▸' }} {{ data.name }}/</template>
            <template v-else>{{ data.name }}</template>
          </span>
          <span v-if="data.childCount !== undefined && !data.children" class="ecc">{{ data.childCount }}</span>
          <span v-else-if="data.type === 'file' && data.previewable === false" class="ebin">{{ t('studio.binaryTag') }}</span>
        </span>
      </template>
    </el-tree>
  </div>
</template>

<style scoped>
.tree-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 2px 0 12px;
}

.etree {
  background: transparent;
  font-family: var(--mono);
  font-size: 12px;
  width: 100%;
  --el-tree-node-hover-bg-color: var(--code-hover-bg);
}

.etree :deep(.el-tree-node__content) {
  height: 28px;
  padding-right: 14px;
  min-width: 0;
  position: relative;
}

.etree :deep(.el-tree-node__expand-icon) {
  display: none;
}

.etree :deep(.el-tree-node.is-current > .el-tree-node__content) {
  background-color: var(--code-hover-bg);
}

.etree :deep(.el-tree-node.is-current > .el-tree-node__content::before) {
  content: '';
  position: absolute;
  left: 0;
  top: 4px;
  bottom: 4px;
  width: 2px;
  background: var(--accent-rule);
}

.enode {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-left: 14px;
  overflow: hidden;
  color: var(--mute);
}

.enode.dir {
  color: var(--ink);
  font-weight: 500;
}

.enode.dotfile {
  color: var(--faint);
}

.enode.selected {
  color: var(--ink);
  font-weight: 600;
}

.enl {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ecc {
  font-size: 12px;
  color: var(--faint);
  flex: none;
  font-variant-numeric: tabular-nums;
}

.ebin {
  font-family: var(--sans);
  font-size: 12px;
  color: var(--faint);
  flex: none;
}
</style>
