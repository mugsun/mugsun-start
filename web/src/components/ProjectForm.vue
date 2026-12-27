<script setup lang="ts">
import { ref, reactive, computed, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FormInstance, FormRules, FormItemProp } from 'element-plus'
import {
  form,
  manual,
  fields,
  serverErrors,
  currentTypeMeta,
  isMobileOnly,
  restorePackage,
  restoreBaseDir,
  restoreName
} from '@/lib/store'
import { FIELD_ERROR_KEYS, type FormFieldKey } from '@/lib/fieldErrors'
import { checkField } from '@/lib/validate'
import type { TopFieldName } from '@/api'

const { t } = useI18n()
const formRef = ref<FormInstance>()
const errors = reactive<Record<string, boolean>>({})

const supportsStarters = computed(() => Boolean(currentTypeMeta.value?.supportsStarters))
const supportsBizPackage = computed(() => Boolean(currentTypeMeta.value?.supportsBizPackage))
const descMax = computed(() => fields.value.description?.maxLength ?? 200)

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
    groupId: [makeRule('groupId')],
    artifactId: [makeRule('artifactId')],
    name: [makeRule('name')],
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
  const list: TopFieldName[] = ['groupId', 'artifactId', 'name', 'baseDir']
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

async function focusField(f: string) {
  formRef.value?.scrollToField(f)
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
      <div class="grid2">
        <el-form-item :label="t('form.group')" prop="groupId" :error="serverErrors.groupId">
          <el-input id="f-groupId" v-model.trim="form.groupId" :title="form.groupId" v-bind="aria('groupId')" spellcheck="false" />
          <template #error="{ error }"><div id="err-groupId" class="field-err">{{ error }}</div></template>
        </el-form-item>
        <el-form-item :label="t('form.artifact')" prop="artifactId" :error="serverErrors.artifactId">
          <el-input id="f-artifactId" v-model.trim="form.artifactId" :title="form.artifactId" v-bind="aria('artifactId')" spellcheck="false" />
          <template #error="{ error }"><div id="err-artifactId" class="field-err">{{ error }}</div></template>
        </el-form-item>
      </div>

      <div class="grid2">
        <el-form-item prop="name" :error="serverErrors.name" class="full-label">
          <template #label>
            <span class="label-row">
              <label for="f-name">{{ t('form.name') }}</label>
              <el-button v-if="manual.name" link type="primary" class="restore" @click="restoreName">{{ t('form.restore') }}</el-button>
            </span>
          </template>
          <el-input id="f-name" v-model="form.name" v-bind="aria('name')" @input="manual.name = true" />
          <template #error="{ error }"><div id="err-name" class="field-err">{{ error }}</div></template>
        </el-form-item>

        <el-form-item prop="baseDir" :error="serverErrors.baseDir" class="full-label">
          <template #label>
            <span class="label-row">
              <label for="f-baseDir">{{ t('form.baseDir') }}</label>
              <el-button v-if="manual.baseDir" link type="primary" class="restore" @click="restoreBaseDir">{{ t('form.restore') }}</el-button>
            </span>
          </template>
          <el-input id="f-baseDir" v-model.trim="form.baseDir" v-bind="aria('baseDir')" spellcheck="false" @input="manual.baseDir = true" />
          <template #error="{ error }"><div id="err-baseDir" class="field-err">{{ error }}</div></template>
        </el-form-item>
      </div>

      <div class="grid2">
        <el-form-item v-if="supportsStarters" prop="packageName" :error="serverErrors.packageName" class="full-label">
          <template #label>
            <span class="label-row">
              <label for="f-packageName">{{ t('form.packageName') }}</label>
              <el-button v-if="manual.packageName" link type="primary" class="restore" @click="restorePackage">{{ t('form.restore') }}</el-button>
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

        <el-form-item :label="t('form.version')" prop="version" :error="serverErrors.version">
          <el-input id="f-version" v-model.trim="form.version" v-bind="aria('version')" spellcheck="false" />
          <template #error="{ error }"><div id="err-version" class="field-err">{{ error }}</div></template>
        </el-form-item>
      </div>
    </template>

    <template v-else>
      <el-form-item prop="baseDir" :error="serverErrors.baseDir" class="full-label">
        <template #label>
          <span class="label-row">
            <label for="f-baseDir">{{ t('form.baseDir') }}</label>
            <el-button v-if="manual.baseDir" link type="primary" class="restore" @click="restoreBaseDir">{{ t('form.restore') }}</el-button>
          </span>
        </template>
        <el-input id="f-baseDir" v-model.trim="form.baseDir" v-bind="aria('baseDir')" spellcheck="false" @input="manual.baseDir = true" />
        <template #error="{ error }"><div id="err-baseDir" class="field-err">{{ error }}</div></template>
      </el-form-item>
    </template>

    <el-form-item :label="t('form.description')" prop="description" :error="serverErrors.description">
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
  </el-form>
</template>

<style scoped>
.pf :deep(.el-form-item) { margin-bottom: 16px; scroll-margin-top: 80px; }
.pf :deep(.el-form-item__label) { font-weight: 500; color: var(--el-text-color-primary); }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 16px; }
@media (max-width: 639px) { .grid2 { grid-template-columns: 1fr; } }
.field-err { font-size: 12px; line-height: 1.5; color: var(--el-color-danger); padding-top: 4px; }
.pf :deep(.el-form-item.is-error) { margin-bottom: 16px; }
.pf :deep(.el-form-item__content) { flex-direction: column; align-items: stretch; }
.label-row { display: inline-flex; width: 100%; justify-content: space-between; align-items: center; gap: 8px; }
.full-label :deep(.el-form-item__label) { width: 100%; padding-right: 0; }
.restore { font-size: 12px; white-space: nowrap; height: auto; padding: 0; }
.hint { font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.45; padding-top: 4px; }
</style>
