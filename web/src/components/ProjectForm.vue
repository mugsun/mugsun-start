<script setup lang="ts">
import { ref, reactive, computed, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowDown, ArrowRight } from '@element-plus/icons-vue'
import type { FormInstance, FormRules, FormItemProp } from 'element-plus'
import {
  form,
  manual,
  fields,
  serverErrors,
  currentTypeMeta,
  isMobileOnly,
  deliveryOptionsMeta,
  effectiveInfraServices,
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
import { checkField, derivePackage } from '@/lib/validate'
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
  'artifactId',
  'baseDir',
  'packageName',
  'bizPackage',
  'version',
  'description'
])

const coordPreview = computed(() => {
  if (supportsStarters.value) return form.packageName || derivePackage(form.groupId, form.artifactId)
  return derivePackage(form.groupId, form.artifactId)
})

const foldMeta = computed(() => {
  const parts: string[] = []
  if (supportsDelivery.value) {
    const d = form.deliveryOptions
    if (d.dockerCompose || d.dockerfile) {
      const n = d.dockerCompose ? effectiveInfraServices.value.length : 0
      parts.push(n > 0 ? `Docker (+${n})` : 'Docker')
    }
    if (d.githubCi) parts.push('CI')
  }
  const ver = (form.version || '1.0.0').replace(/-SNAPSHOT$/i, '')
  parts.push(ver)
  return parts.join(' · ')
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
      <div class="group-head">
        <h2 class="group-title">{{ t('form.sectionTitle') }}</h2>
        <span class="group-meta" :title="coordPreview">{{ coordPreview }}</span>
      </div>

      <!-- 紧凑双列：项目名称 + Group ID -->
      <div class="coord-row">
        <el-form-item :label="t('form.projectNameLabel')" prop="name" :error="serverErrors.name" class="coord-item">
          <el-input
            id="f-name"
            class="mono-input"
            :model-value="form.name"
            :placeholder="t('form.projectNamePlaceholder')"
            v-bind="aria('name')"
            @update:model-value="onProjectNameInput"
          />
          <template #error="{ error }"><div id="err-name" class="field-err">{{ error }}</div></template>
        </el-form-item>

        <el-form-item :label="t('form.group')" prop="groupId" :error="serverErrors.groupId" class="coord-item">
          <el-input
            id="f-groupId"
            v-model.trim="form.groupId"
            class="mono-input"
            :title="form.groupId"
            v-bind="aria('groupId')"
            spellcheck="false"
          />
          <template #error="{ error }"><div id="err-groupId" class="field-err">{{ error }}</div></template>
        </el-form-item>
      </div>

      <div v-if="nameSlugFallback" class="slug-fallback">
        {{ t('form.slugFallbackHint', { artifact: form.artifactId }) }}
      </div>

      <!-- 折叠触发条：高级坐标与交付配置 -->
      <button
        type="button"
        class="fold-row"
        data-testid="toggle-advanced-config"
        :aria-expanded="uiState.advancedConfig"
        @click="uiState.advancedConfig = !uiState.advancedConfig"
      >
        <span class="fold-label">
          <span>{{ t('form.advancedToggle') }}</span>
          <span v-if="hasCustomAdvancedConfig && !uiState.advancedConfig" class="custom-dot">· {{ t('form.customizedBadge') }}</span>
        </span>
        <span class="fold-meta">
          <span>{{ foldMeta }}</span>
          <el-icon :size="12" aria-hidden="true">
            <ArrowDown v-if="uiState.advancedConfig" />
            <ArrowRight v-else />
          </el-icon>
        </span>
      </button>

      <!-- 高级坐标与交付选项（v-show 保持校验与分享链接自动展开聚焦） -->
      <div v-show="uiState.advancedConfig" class="adv-panel" data-testid="advanced-config-panel">
        <div class="grid2">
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
              class="mono-input"
              :title="form.artifactId"
              v-bind="aria('artifactId')"
              spellcheck="false"
              @input="onArtifactIdInput"
            />
            <template #error="{ error }"><div id="err-artifactId" class="field-err">{{ error }}</div></template>
          </el-form-item>

          <el-form-item prop="baseDir" :error="serverErrors.baseDir" class="full-label">
            <template #label>
              <span class="label-row">
                <label for="f-baseDir">{{ t('form.baseDir') }}</label>
                <el-button v-if="manual.baseDir" link type="primary" class="restore" @click="restoreBaseDir">
                  {{ t('form.restore') }}
                </el-button>
              </span>
            </template>
            <el-input
              id="f-baseDir"
              v-model.trim="form.baseDir"
              class="mono-input"
              v-bind="aria('baseDir')"
              spellcheck="false"
              @input="manual.baseDir = true"
            />
            <template #error="{ error }"><div id="err-baseDir" class="field-err">{{ error }}</div></template>
          </el-form-item>
        </div>

        <el-form-item :label="t('form.version')" prop="version" :error="serverErrors.version">
          <el-input id="f-version" v-model.trim="form.version" class="mono-input" v-bind="aria('version')" spellcheck="false" />
          <template #error="{ error }"><div id="err-version" class="field-err">{{ error }}</div></template>
        </el-form-item>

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
            class="mono-input"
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
            class="mono-input"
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
          <div class="delivery-title">{{ t('form.deliveryTitle') }}</div>
          <DeliveryOptions v-model="form.deliveryOptions" :options="deliveryOptionsMeta" />
        </div>
      </div>
    </template>

    <!-- mobile-app 形态的工程目录名与项目描述（内嵌于合规折叠区） -->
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
          <el-input
            id="f-baseDir"
            v-model.trim="form.baseDir"
            class="mono-input"
            v-bind="aria('baseDir')"
            spellcheck="false"
            @input="manual.baseDir = true"
          />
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
.group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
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
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}

.coord-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

@media (max-width: 420px) {
  .coord-row {
    grid-template-columns: 1fr;
    gap: 10px;
  }
}

.pf :deep(.el-form-item) {
  margin-bottom: 10px;
  scroll-margin-top: 72px;
}

.coord-item {
  margin-bottom: 0 !important;
}

.pf :deep(.el-form-item__label) {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
  line-height: 1.4;
  margin-bottom: 4px;
  padding-right: 0;
}

.pf :deep(.el-form-item__content) {
  flex-direction: column;
  align-items: stretch;
}

.pf :deep(.el-input__wrapper) {
  min-height: 34px;
}

.mono-input :deep(.el-input__inner) {
  font-family: var(--mono);
  font-size: 13px;
  color: var(--text-1);
}

.slug-fallback {
  margin-top: 6px;
  font-size: 12px;
  color: var(--warn-text);
  line-height: 1.4;
}

.fold-row {
  appearance: none;
  margin-top: 10px;
  width: 100%;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  text-align: left;
  font-family: var(--sans);
  font-size: 12px;
  color: var(--text-2);
  cursor: pointer;
  transition: border-color 0.14s, color 0.14s;
}

.fold-row:hover {
  border-color: var(--border-hover);
  color: var(--text-1);
}

.fold-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-weight: 500;
  white-space: nowrap;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.custom-dot {
  color: var(--brand-accent);
  font-weight: 500;
  flex: none;
}

.fold-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: none;
}

.adv-panel {
  margin-top: 8px;
  padding: 12px;
  border-radius: 6px;
  background: var(--bg);
  border: 1px solid var(--border);
}

.grid2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 10px;
}

@media (max-width: 480px) {
  .grid2 {
    grid-template-columns: 1fr;
  }
}

.field-err {
  font-size: 12px;
  line-height: 1.45;
  color: var(--el-color-danger);
  padding-top: 3px;
}

.label-row {
  display: inline-flex;
  width: 100%;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.full-label :deep(.el-form-item__label) {
  width: 100%;
}

.restore {
  font-size: 12px;
  white-space: nowrap;
  height: auto;
  padding: 0;
}

.hint {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.45;
  padding-top: 3px;
}

.desc-item {
  margin-bottom: 12px !important;
}

.delivery-block {
  padding-top: 10px;
  border-top: 1px solid var(--border-soft);
}

.delivery-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  margin-bottom: 6px;
}
</style>
