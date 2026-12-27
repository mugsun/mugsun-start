<script setup lang="ts">
import { ref, reactive, computed, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FormInstance, FormRules, FormItemProp } from 'element-plus'
import { form, appOptionFields, serverErrors } from '@/lib/store'
import { FIELD_ERROR_KEYS, type FormFieldKey } from '@/lib/fieldErrors'
import { checkAppOptionField } from '@/lib/validate'
import { loc } from '@/lib/l10n'
import type { AppOptionFieldMeta, AppOptionsRequest } from '@/api'

const props = withDefaults(defineProps<{ standalone?: boolean }>(), { standalone: false })
const { t, locale } = useI18n()
const formRef = ref<FormInstance>()
const errors = reactive<Record<string, boolean>>({})
const showAdvanced = ref(props.standalone)

const primaryFields = computed(() => appOptionFields.value.filter((f) => !f.advanced))
const advancedFields = computed(() => appOptionFields.value.filter((f) => f.advanced))
const fieldMap = computed(() => new Map<keyof AppOptionsRequest, AppOptionFieldMeta>(appOptionFields.value.map((f) => [f.id, f])))

const affectedFiles = computed(() => {
  const set = new Set<string>()
  for (const f of appOptionFields.value) {
    for (const file of f.modifiesFiles ?? []) set.add(file)
  }
  return [...set]
})

function makeRule(f: AppOptionFieldMeta) {
  return {
    trigger: 'blur',
    validator: (_r: unknown, v: string | boolean, cb: (e?: Error) => void) => {
      const err = checkAppOptionField(v, fieldMap.value.get(f.id))
      const fk = `appOptions.${f.id}` as FormFieldKey
      const key = err ? FIELD_ERROR_KEYS[fk]?.[err] : undefined
      cb(err ? new Error(t(key ?? 'form.err.controlChars')) : undefined)
    }
  }
}

const rules = computed<FormRules>(() => {
  const r: FormRules = {}
  for (const f of appOptionFields.value) {
    if (f.type === 'boolean') continue
    if (f.advanced && !showAdvanced.value) continue
    r[f.id] = [makeRule(f)]
  }
  return r
})

const onValidate = (prop: FormItemProp, ok: boolean) => {
  errors[String(prop)] = !ok
}
const srvErr = (id: keyof AppOptionsRequest) => serverErrors[`appOptions.${id}` as FormFieldKey]
const bad = (id: keyof AppOptionsRequest) => errors[id] || !!srvErr(id)
const aria = (id: keyof AppOptionsRequest) => ({
  'aria-invalid': bad(id) ? 'true' : 'false',
  'aria-describedby': bad(id) ? `err-app-${id}` : undefined
})

const placeholderFor = (id: keyof AppOptionsRequest): string => {
  if (id === 'wxAppId') return 'wx1234567890abcdef'
  if (id === 'harmonyBundleName') return 'com.acme.shop'
  if (id === 'dcloudAppId') return '__UNI__1234567'
  if (id === 'apiBaseUrl') return 'https://api.acme.com'
  if (id === 'contactEmail') return 'support@acme.com'
  return ''
}

async function focusField(id: string) {
  formRef.value?.scrollToField(id)
  await nextTick()
  document.getElementById(`f-app-${id}`)?.focus({ preventScroll: true })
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
    const first = appOptionFields.value.find((f) => badFields.includes(f.id))
    if (first) await focusField(first.id)
  }
  return badFields.length
}

async function focusFirstServerError(): Promise<boolean> {
  const first = appOptionFields.value.find((f) => srvErr(f.id))
  if (!first) return false
  if (first.advanced) showAdvanced.value = true
  await nextTick()
  await focusField(first.id)
  return true
}

defineExpose({ validateAll, focusFirstServerError })
</script>

<template>
  <div class="app-form-wrap">
    <el-form
      ref="formRef"
      :model="form.appOptions"
      :rules="rules"
      label-position="top"
      class="af"
      :validate-on-rule-change="false"
      @validate="onValidate"
    >
      <div class="grid2">
        <template v-for="f in primaryFields" :key="f.id">
          <el-form-item :label="loc(f.name, locale)" :prop="f.id" :error="srvErr(f.id)" :class="{ span2: f.id === 'apiBaseUrl' || f.id === 'harmonyBundleName' }">
            <el-select
              v-if="f.type === 'enum'"
              :id="`f-app-${f.id}`"
              v-model="(form.appOptions[f.id] as string)"
              style="width: 100%"
            >
              <el-option v-for="v in f.values ?? []" :key="v.id" :value="v.id" :label="loc(v.name, locale)" />
            </el-select>
            <el-input
              v-else
              :id="`f-app-${f.id}`"
              v-model.trim="(form.appOptions[f.id] as string)"
              :placeholder="placeholderFor(f.id)"
              v-bind="aria(f.id)"
              spellcheck="false"
            />
            <div v-if="f.id === 'harmonyBundleName'" class="hint">{{ t('app.harmonyGuardHint') }}</div>
            <div v-else class="hint">{{ loc(f.description, locale) }}</div>
            <template #error="{ error }"><div :id="`err-app-${f.id}`" class="field-err">{{ error }}</div></template>
          </el-form-item>
        </template>
      </div>

      <div v-if="advancedFields.length" class="adv-block">
        <el-button link type="primary" class="adv-toggle" @click="showAdvanced = !showAdvanced">
          {{ showAdvanced ? t('app.collapseCompliance') : t('app.expandCompliance') }}
        </el-button>

        <div v-if="showAdvanced" class="grid2 adv-grid">
          <template v-for="f in advancedFields" :key="f.id">
            <el-form-item
              v-if="f.type === 'boolean'"
              :prop="f.id"
              class="span2 switch-item"
            >
              <label class="switch-row">
                <div class="switch-text">
                  <span class="sn">{{ loc(f.name, locale) }}</span>
                  <span class="sd">{{ loc(f.description, locale) }}</span>
                </div>
                <el-switch v-model="(form.appOptions[f.id] as boolean)" :aria-label="loc(f.name, locale)" />
              </label>
            </el-form-item>
            <el-form-item v-else :label="loc(f.name, locale)" :prop="f.id" :error="srvErr(f.id)">
              <el-input
                :id="`f-app-${f.id}`"
                v-model.trim="(form.appOptions[f.id] as string)"
                :placeholder="placeholderFor(f.id)"
                v-bind="aria(f.id)"
                spellcheck="false"
              />
              <div class="hint">{{ loc(f.description, locale) }}</div>
              <template #error="{ error }"><div :id="`err-app-${f.id}`" class="field-err">{{ error }}</div></template>
            </el-form-item>
          </template>
        </div>
      </div>
    </el-form>

    <div v-if="affectedFiles.length" class="mod-files">
      <span class="mf-label">{{ t('app.modifiesFiles') }}:</span>
      <code v-for="file in affectedFiles" :key="file" class="mf-chip">{{ file }}</code>
    </div>
  </div>
</template>

<style scoped>
.app-form-wrap { display: flex; flex-direction: column; gap: 8px; }
.af :deep(.el-form-item) { margin-bottom: 14px; scroll-margin-top: 80px; }
.af :deep(.el-form-item__label) { font-weight: 500; color: var(--el-text-color-primary); }
.af :deep(.el-form-item__content) { flex-direction: column; align-items: stretch; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
.span2 { grid-column: 1 / -1; }
@media (max-width: 639px) { .grid2 { grid-template-columns: 1fr; } .span2 { grid-column: auto; } }
.field-err { font-size: 12px; line-height: 1.5; color: var(--el-color-danger); padding-top: 4px; }
.hint { font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.45; padding-top: 4px; }
.adv-block { border-top: 1px dashed var(--el-border-color); padding-top: 8px; }
.adv-toggle { font-size: 13px; padding: 2px 0; height: auto; margin-bottom: 8px; }
.adv-grid { margin-top: 6px; }
.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  cursor: pointer;
}
.switch-text { display: flex; flex-direction: column; gap: 2px; }
.sn { font-size: 13px; font-weight: 600; color: var(--el-text-color-primary); }
.sd { font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.45; }
.mod-files { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding-top: 6px; font-size: 12px; }
.mf-label { color: var(--el-text-color-secondary); }
.mf-chip {
  font-family: var(--mono);
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-regular);
}
</style>
