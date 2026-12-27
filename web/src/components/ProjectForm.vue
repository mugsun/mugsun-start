<script setup lang="ts">
import { ref, reactive, computed, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowDown, ArrowUp } from '@element-plus/icons-vue'
import type { FormInstance, FormRules, FormItemProp } from 'element-plus'
import {
  form,
  manual,
  fields,
  serverErrors,
  currentTypeMeta,
  isMobileOnly,
  deliveryOptionsMeta,
  nameSlugFallback,
  hasCustomAdvancedConfig,
  uiState,
  onProjectNameInput,
  onArtifactIdInput,
  restoreArtifactId,
  restorePackage,
  restoreBaseDir
} from '@/lib/store'
import { FIELD_ERROR_KEYS, type FormFieldKey } from '@/lib/fieldErrors'
import { checkField } from '@/lib/validate'
import type { TopFieldName } from '@/api'
import DeliveryOptions from './DeliveryOptions.vue'

const { t } = useI18n()
const formRef = ref<FormInstance>()
const errors = reactive<Record<string, boolean>>({})

const supportsStarters = computed(() => Boolean(currentTypeMeta.value?.supportsStarters))
const supportsBizPackage = computed(() => Boolean(currentTypeMeta.value?.supportsBizPackage))
const supportsDelivery = computed(() => Boolean(currentTypeMeta.value?.supportsDeliveryOptions && deliveryOptionsMeta.value.length))
const descMax = computed(() => fields.value.description?.maxLength ?? 200)

const ADVANCED_FIELDS: ReadonlySet<string> = new Set([
  'groupId',
  'artifactId',
  'baseDir',
  'packageName',
  'bizPackage',
  'version',
  'description'
])

const deliverySummary = computed(() => {
  if (!supportsDelivery.value) return ''
  const d = form.deliveryOptions
  const count = [d.dockerCompose, d.dockerfile, d.githubCi].filter(Boolean).length
  if (count === 3) return t('form.autoSummaryDeliveryAll')
  if (count === 0) return t('form.autoSummaryDeliveryNone')
  const items: string[] = []
  if (d.dockerCompose) items.push('Compose')
  if (d.dockerfile) items.push('Docker')
  if (d.githubCi) items.push('CI')
  return items.join(' / ')
})

const autoSummaryText = computed(() => {
  const dir = form.baseDir || form.artifactId || '-'
  const base = supportsStarters.value
    ? t('form.autoSummaryStarter', { dir, pkg: form.packageName || '-' })
    : t('form.autoSummary', { dir, group: form.groupId || '-', artifact: form.artifactId || '-' })
  return deliverySummary.value ? `${base} · ${deliverySummary.value}` : base
})

const makeRule = (f: TopFieldName) => ({
  trigger: 'blur',
  validator: (_r: unknown, v: string, cb: (e?: Error) => void) => {
    const raw = f === 'name' ? (v ?? '').trim() : (v ?? '')
    const baseSpec = fields.value[f]
    const spec =
      f === 'packageName'
        ? { ...baseSpec, required: supportsStarters.value }
        : f === 'name'
          ? { ...baseSpec, required: !isMobileOnly.value }
          : baseSpec
    const err = checkField(raw, spec, {
      javaPackage: f === 'packageName' || f === 'bizPackage',
      forbidDotDot: f === 'baseDir',
      forbidControlChars: f === 'name' || f === 'description'
    })
    const key = err ? FIELD_ERROR_KEYS[f]?.[err] : undefined
    cb(err ? new Error(t(key ?? 'form.err.description')) : undefined)
  }
})

const rules = computed<FormRules>(() => {
  if (isMobileOnly.value) {
    return {
      baseDir: [makeRule('baseDir')],
      description: [makeRule('description')]
    }
  }
  const r: FormRules = {
    name: [makeRule('name')],
    groupId: [makeRule('groupId')],
    artifactId: [makeRule('artifactId')],
    baseDir: [makeRule('baseDir')],
    version: [makeRule('version')],
    description: [makeRule('description')]
  }
  if (supportsStarters.value) r.packageName = [makeRule('packageName')]
  if (supportsBizPackage.value) r.bizPackage = [makeRule('bizPackage')]
  return r
})

const visibleFields = computed<TopFieldName[]>(() => {
  if (isMobileOnly.value) return ['baseDir', 'description']
  const list: TopFieldName[] = ['name', 'groupId', 'artifactId', 'baseDir']
  if (supportsStarters.value) list.push('packageName')
  if (supportsBizPackage.value) list.push('bizPackage')
  list.push('version', 'description')
  return list
})

const onValidate = (prop: FormItemProp, ok: boolean) => {
  errors[String(prop)] = !ok
}
const bad = (p: TopFieldName) => errors[p] || !!serverErrors[p as FormFieldKey]
const aria = (p: TopFieldName) => ({
  'aria-invalid': bad(p) ? 'true' : 'false',
  'aria-describedby': bad(p) ? `err-${p}` : undefined
})

async function ensureExpandedForField(field: string) {
  if (isMobileOnly.value) {
    if (!uiState.mobileAdvanced) {
      uiState.mobileAdvanced = true
      await nextTick()
    }
    return
  }
  if (ADVANCED_FIELDS.has(field) && !uiState.advancedConfig) {
    uiState.advancedConfig = true
    await nextTick()
  }
}

async function focusField(f: string) {
  await ensureExpandedForField(f)
  if (typeof Element !== 'undefined' && typeof Element.prototype.scrollIntoView === 'function') {
    formRef.value?.scrollToField(f)
  }
  await nextTick()
  document.getElementById(`f-${f}`)?.focus({ preventScroll: true })
}

async function validateAll(): Promise<number> {
  if (!formRef.value) return 0
  let badFields: string[] = []
  try {
    await formRef.value.validate()
  } catch (f) {
    badFields = Object.keys((f as object) || {})
  }
  if (badFields.length) {
    const first = visibleFields.value.find((f) => badFields.includes(f))
    if (first) await focusField(first)
  }
  return badFields.length
}

async function focusFirstServerError(): Promise<boolean> {
  const first = visibleFields.value.find((f) => serverErrors[f as FormFieldKey])
  if (!first) return false
  await focusField(first)
  return true
}

defineExpose({ validateAll, focusFirstServerError })
</script>

<template>
  <el-form
    ref="formRef"
    :model="form"
    :rules="rules"
    label-position="top"
    class="pf"
    :validate-on-rule-change="false"
    @validate="onValidate"
  >
    <template v-if="!isMobileOnly">
      <!-- 默认仅露 1 个大号「项目名称」输入框 -->
      <el-form-item :label="t('form.projectNameLabel')" prop="name" :error="serverErrors.name" class="hero-name-item">
        <el-input
          id="f-name"
          size="large"
          :model-value="form.name"
          :placeholder="t('form.projectNamePlaceholder')"
          v-bind="aria('name')"
          @update:model-value="onProjectNameInput"
        />
        <template #error="{ error }"><div id="err-name" class="field-err">{{ error }}</div></template>
      </el-form-item>

      <!-- 1 行自动推导摘要 + 折叠触发器 -->
      <div class="derived-bar">
        <div class="derived-text">
          <span class="derived-main">{{ autoSummaryText }}</span>
          <span v-if="nameSlugFallback" class="slug-fallback">
            · {{ t('form.slugFallbackHint', { artifact: form.artifactId }) }}
          </span>
          <span v-else-if="hasCustomAdvancedConfig && !uiState.advancedConfig" class="custom-dot">
            · {{ t('form.customizedBadge') }}
          </span>
        </div>
        <button
          type="button"
          class="adv-toggle"
          data-testid="toggle-advanced-config"
          :aria-expanded="uiState.advancedConfig"
          @click="uiState.advancedConfig = !uiState.advancedConfig"
        >
          <span>{{ uiState.advancedConfig ? t('form.collapseAdvanced') : t('form.expandAdvanced') }}</span>
          <el-icon :size="12" aria-hidden="true">
            <ArrowUp v-if="uiState.advancedConfig" />
            <ArrowDown v-else />
          </el-icon>
        </button>
      </div>

      <!-- 高级坐标与交付选项折叠区（使用 v-show 保证表单校验可捕获隐藏字段并自动展开聚焦） -->
      <div v-show="uiState.advancedConfig" class="adv-panel" data-testid="advanced-config-panel">
        <div class="grid2">
          <el-form-item :label="t('form.group')" prop="groupId" :error="serverErrors.groupId">
            <el-input id="f-groupId" v-model.trim="form.groupId" :title="form.groupId" v-bind="aria('groupId')" spellcheck="false" />
            <template #error="{ error }"><div id="err-groupId" class="field-err">{{ error }}</div></template>
          </el-form-item>

          <el-form-item prop="artifactId" :error="serverErrors.artifactId" class="full-label">
            <template #label>
              <span class="label-row">
                <label for="f-artifactId">{{ t('form.artifact') }}</label>
                <el-button v-if="manual.artifactId" link type="primary" class="restore" @click="restoreArtifactId">
                  {{ t('form.restore') }}
                </el-button>
              </span>
            </template>
            <el-input
              id="f-artifactId"
              v-model.trim="form.artifactId"
              :title="form.artifactId"
              v-bind="aria('artifactId')"
              spellcheck="false"
              @input="onArtifactIdInput"
            />
            <template #error="{ error }"><div id="err-artifactId" class="field-err">{{ error }}</div></template>
          </el-form-item>
        </div>

        <div class="grid2">
          <el-form-item prop="baseDir" :error="serverErrors.baseDir" class="full-label">
            <template #label>
              <span class="label-row">
                <label for="f-baseDir">{{ t('form.baseDir') }}</label>
                <el-button v-if="manual.baseDir" link type="primary" class="restore" @click="restoreBaseDir">
                  {{ t('form.restore') }}
                </el-button>
              </span>
            </template>
            <el-input id="f-baseDir" v-model.trim="form.baseDir" v-bind="aria('baseDir')" spellcheck="false" @input="manual.baseDir = true" />
            <template #error="{ error }"><div id="err-baseDir" class="field-err">{{ error }}</div></template>
          </el-form-item>

          <el-form-item :label="t('form.version')" prop="version" :error="serverErrors.version">
            <el-input id="f-version" v-model.trim="form.version" v-bind="aria('version')" spellcheck="false" />
            <template #error="{ error }"><div id="err-version" class="field-err">{{ error }}</div></template>
          </el-form-item>
        </div>

        <el-form-item v-if="supportsStarters" prop="packageName" :error="serverErrors.packageName" class="full-label">
          <template #label>
            <span class="label-row">
              <label for="f-packageName">{{ t('form.packageName') }}</label>
              <el-button v-if="manual.packageName" link type="primary" class="restore" @click="restorePackage">
                {{ t('form.restore') }}
              </el-button>
            </span>
          </template>
          <el-input
            id="f-packageName"
            v-model.trim="form.packageName"
            :title="form.packageName"
            v-bind="aria('packageName')"
            spellcheck="false"
            @input="manual.packageName = true"
          />
          <template #error="{ error }"><div id="err-packageName" class="field-err">{{ error }}</div></template>
        </el-form-item>

        <el-form-item v-else-if="supportsBizPackage" :label="t('form.bizPackage')" prop="bizPackage" :error="serverErrors.bizPackage">
          <el-input
            id="f-bizPackage"
            v-model.trim="form.bizPackage"
            :placeholder="t('form.bizPackagePlaceholder')"
            v-bind="aria('bizPackage')"
            spellcheck="false"
          />
          <div class="hint">{{ t('form.bizPackageHint') }}</div>
          <template #error="{ error }"><div id="err-bizPackage" class="field-err">{{ error }}</div></template>
        </el-form-item>

        <el-form-item :label="t('form.description')" prop="description" :error="serverErrors.description" class="desc-item">
          <el-input
            id="f-description"
            v-model="form.description"
            v-bind="aria('description')"
            :maxlength="descMax"
            show-word-limit
            @input="manual.description = true"
          />
          <template #error="{ error }"><div id="err-description" class="field-err">{{ error }}</div></template>
        </el-form-item>

        <div v-if="supportsDelivery" class="delivery-block">
          <div class="delivery-title">{{ t('info.delivery') }}</div>
          <DeliveryOptions v-model="form.deliveryOptions" :options="deliveryOptionsMeta" />
        </div>
      </div>
    </template>

    <!-- mobile-app 形态的工程目录名与项目描述（内嵌于第 3 步折叠区） -->
    <template v-else>
      <div class="grid2">
        <el-form-item prop="baseDir" :error="serverErrors.baseDir" class="full-label">
          <template #label>
            <span class="label-row">
              <label for="f-baseDir">{{ t('form.baseDir') }}</label>
              <el-button v-if="manual.baseDir" link type="primary" class="restore" @click="restoreBaseDir">
                {{ t('form.restore') }}
              </el-button>
            </span>
          </template>
          <el-input id="f-baseDir" v-model.trim="form.baseDir" v-bind="aria('baseDir')" spellcheck="false" @input="manual.baseDir = true" />
          <template #error="{ error }"><div id="err-baseDir" class="field-err">{{ error }}</div></template>
        </el-form-item>

        <el-form-item :label="t('form.description')" prop="description" :error="serverErrors.description">
          <el-input
            id="f-description"
            v-model="form.description"
            v-bind="aria('description')"
            :maxlength="descMax"
            @input="manual.description = true"
          />
          <template #error="{ error }"><div id="err-description" class="field-err">{{ error }}</div></template>
        </el-form-item>
      </div>
    </template>
  </el-form>
</template>

<style scoped>
.pf :deep(.el-form-item) { margin-bottom: 12px; scroll-margin-top: 84px; }
.pf :deep(.el-form-item__label) {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
  line-height: 1.4;
  margin-bottom: 5px;
}
.hero-name-item { margin-bottom: 8px !important; }
.hero-name-item :deep(.el-form-item__label) { font-weight: 600; }
.derived-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
}
.derived-text { min-width: 0; font-family: var(--mono); font-size: 11.5px; color: var(--text-secondary); }
.slug-fallback { font-family: var(--el-font-family); color: var(--warn-text); }
.custom-dot { font-family: var(--el-font-family); color: var(--link); font-weight: 500; }
.adv-toggle {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 2px 0;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--link);
  cursor: pointer;
  white-space: nowrap;
}
.adv-toggle:hover { text-decoration: underline; }
.adv-panel {
  margin-top: 12px;
  padding: 16px;
  border-radius: 8px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
}
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
@media (max-width: 639px) { .grid2 { grid-template-columns: 1fr; } }
.field-err { font-size: 12px; line-height: 1.5; color: var(--el-color-danger); padding-top: 3px; }
.pf :deep(.el-form-item__content) { flex-direction: column; align-items: stretch; }
.label-row { display: inline-flex; width: 100%; justify-content: space-between; align-items: center; gap: 8px; }
.full-label :deep(.el-form-item__label) { width: 100%; padding-right: 0; }
.restore { font-size: 12px; white-space: nowrap; height: auto; padding: 0; }
.hint { font-size: 12px; color: var(--text-secondary); line-height: 1.45; padding-top: 3px; }
.desc-item { margin-bottom: 14px !important; }
.delivery-block {
  padding-top: 12px;
  border-top: 1px solid var(--border-subtle);
}
.delivery-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 6px;
}
</style>
