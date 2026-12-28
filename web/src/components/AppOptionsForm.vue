<script setup lang="ts">
import { ref, reactive, computed, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FormInstance, FormRules, FormItemProp } from 'element-plus'
import {
  form,
  manual,
  appOptionFields,
  serverErrors,
  uiState,
  onAppNameInput,
  restoreAppSlug
} from '@/lib/store'
import { FIELD_ERROR_KEYS, type FormFieldKey } from '@/lib/fieldErrors'
import { checkAppOptionField } from '@/lib/validate'
import { loc } from '@/lib/l10n'
import type { AppOptionFieldMeta, AppOptionsRequest } from '@/api'

const props = withDefaults(
  defineProps<{
    standalone?: boolean
    section?: 'all' | 'primary' | 'compliance'
  }>(),
  { standalone: false, section: 'all' }
)

const { t, te, locale } = useI18n()
const formRef = ref<FormInstance>()
const errors = reactive<Record<string, boolean>>({})

const expanded = computed({
  get: () => (props.standalone ? true : uiState.addonAdvanced),
  set: (v: boolean) => {
    if (props.standalone) uiState.mobileAdvanced = v
    else uiState.addonAdvanced = v
  }
})

const fieldMap = computed(() => new Map<keyof AppOptionsRequest, AppOptionFieldMeta>(appOptionFields.value.map((f) => [f.id, f])))

const STANDALONE_PRIMARY: ReadonlySet<keyof AppOptionsRequest> = new Set(['appName', 'adapter', 'apiBaseUrl'])
const ADDON_PRIMARY: ReadonlySet<keyof AppOptionsRequest> = new Set(['appName', 'appSlug', 'apiBaseUrl'])

const primarySet = computed(() => (props.standalone ? STANDALONE_PRIMARY : ADDON_PRIMARY))
const primaryFields = computed(() => appOptionFields.value.filter((f) => primarySet.value.has(f.id)))
const collapsedFields = computed(() => appOptionFields.value.filter((f) => !primarySet.value.has(f.id)))
const adapterField = computed(() => fieldMap.value.get('adapter'))

const showStandalonePrimary = computed(() => props.standalone && (props.section === 'all' || props.section === 'primary'))
const showStandaloneCompliance = computed(() => props.standalone && (props.section === 'all' || props.section === 'compliance'))

const activeFieldIds = computed<Set<keyof AppOptionsRequest>>(() => {
  if (!props.standalone || props.section === 'all') return new Set(appOptionFields.value.map((f) => f.id))
  if (props.section === 'primary') return new Set(primaryFields.value.map((f) => f.id))
  return new Set(collapsedFields.value.map((f) => f.id))
})

function adapterLabel(id: string, fallback: Parameters<typeof loc>[0]): string {
  const key = `app.adapterShort.${id}`
  return te(key) ? t(key) : loc(fallback, locale.value)
}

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
    if (f.type === 'boolean' || !activeFieldIds.value.has(f.id)) continue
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
  if (id === 'appName') return t('app.appNamePlaceholder')
  if (id === 'wxAppId') return 'wx1234567890abcdef'
  if (id === 'harmonyBundleName') return 'com.acme.shop'
  if (id === 'dcloudAppId') return '__UNI__1234567'
  if (id === 'apiBaseUrl') return 'https://api.acme.com'
  if (id === 'contactEmail') return 'support@acme.com'
  return ''
}

async function ensureExpandedForField(id: keyof AppOptionsRequest) {
  if (!primarySet.value.has(id) && !expanded.value) {
    expanded.value = true
    await nextTick()
  }
}

async function focusField(id: keyof AppOptionsRequest) {
  await ensureExpandedForField(id)
  if (typeof Element !== 'undefined' && typeof Element.prototype.scrollIntoView === 'function') {
    formRef.value?.scrollToField(id)
  }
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
    const first = appOptionFields.value.find((f) => activeFieldIds.value.has(f.id) && badFields.includes(f.id))
    if (first) await focusField(first.id)
  }
  return badFields.length
}

async function focusFirstServerError(): Promise<boolean> {
  const first = appOptionFields.value.find((f) => activeFieldIds.value.has(f.id) && srvErr(f.id))
  if (!first) return false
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
      <!-- 独立 mobile-app 左列：02 应用基础（3 项建筑底线输入） -->
      <template v-if="showStandalonePrimary">
        <div class="sec-head">
          <span class="sec-label">
            <span class="sec-num" aria-hidden="true">02</span>
            <h2 class="sec-title">{{ t('app.sectionTitle') }}</h2>
          </span>
          <span class="sec-meta" data-clarity-mask="true">{{ form.appOptions.appSlug || 'mugsun-app' }}</span>
        </div>

        <el-form-item :label="t('app.appNameLabel')" prop="appName" :error="srvErr('appName')">
          <el-input
            id="f-app-appName"
            class="is-primary"
            :model-value="form.appOptions.appName"
            :placeholder="t('app.appNamePlaceholder')"
            data-clarity-mask="true"
            v-bind="aria('appName')"
            @update:model-value="onAppNameInput"
          />
          <template #error="{ error }"><div id="err-app-appName" class="field-err">{{ error }}</div></template>
        </el-form-item>

        <el-form-item v-if="adapterField" :label="t('app.adapterLabel')" prop="adapter" :error="srvErr('adapter')">
          <el-radio-group
            id="f-app-adapter"
            v-model="form.appOptions.adapter"
            class="adapter-tabs"
            :aria-label="t('app.adapterLabel')"
          >
            <el-radio
              v-for="v in adapterField.values ?? []"
              :key="v.id"
              :value="v.id"
              class="adapter-tab"
              :class="{ active: form.appOptions.adapter === v.id }"
            >
              {{ adapterLabel(v.id, v.name) }}
            </el-radio>
          </el-radio-group>
          <template #error="{ error }"><div id="err-app-adapter" class="field-err">{{ error }}</div></template>
        </el-form-item>

        <el-form-item
          :label="t('app.apiUrlLabel')"
          prop="apiBaseUrl"
          :error="srvErr('apiBaseUrl')"
          :class="{ muted: form.appOptions.adapter === 'mock' }"
        >
          <el-input
            id="f-app-apiBaseUrl"
            v-model.trim="form.appOptions.apiBaseUrl"
            class="mono-input"
            :placeholder="placeholderFor('apiBaseUrl')"
            data-clarity-mask="true"
            v-bind="aria('apiBaseUrl')"
            spellcheck="false"
          />
          <div v-if="form.appOptions.adapter === 'mock'" class="hint">{{ t('app.apiUrlMockHint') }}</div>
          <template #error="{ error }"><div id="err-app-apiBaseUrl" class="field-err">{{ error }}</div></template>
        </el-form-item>
      </template>

      <!-- 独立 mobile-app 右列：03 工程标识与上架合规（全部 8 项双列底线输入，直接平铺无遮蔽） -->
      <template v-if="showStandaloneCompliance">
        <div class="sec-head" :class="{ 'sep-top': section === 'all' }">
          <span class="sec-label">
            <span class="sec-num" aria-hidden="true">03</span>
            <h2 class="sec-title">{{ t('app.complianceSectionTitle') }}</h2>
          </span>
          <span class="sec-meta">{{ t('app.groupCompliance') }}</span>
        </div>

        <div class="compliance-panel" data-testid="app-advanced-panel">
          <div class="grid2">
            <el-form-item prop="appSlug" :error="srvErr('appSlug')" class="full-label span2">
              <template #label>
                <span class="label-row">
                  <label for="f-app-appSlug">{{ loc(fieldMap.get('appSlug')?.name, locale) }}</label>
                  <button v-if="manual.appSlug" type="button" class="restore" @click="restoreAppSlug">
                    {{ t('form.restore') }}
                  </button>
                </span>
              </template>
              <el-input
                id="f-app-appSlug"
                v-model.trim="form.appOptions.appSlug"
                class="mono-input"
                data-clarity-mask="true"
                v-bind="aria('appSlug')"
                spellcheck="false"
                @input="manual.appSlug = true"
              />
              <template #error="{ error }"><div id="err-app-appSlug" class="field-err">{{ error }}</div></template>
            </el-form-item>
          </div>

          <slot name="extra-identity" />

          <div class="grid2 compliance-fields">
            <template v-for="f in collapsedFields.filter((x) => x.id !== 'appSlug')" :key="f.id">
              <el-form-item v-if="f.type === 'boolean'" :prop="f.id" class="span2 check-item">
                <el-checkbox v-model="(form.appOptions[f.id] as boolean)" class="clean-check">
                  <span class="ck-n">{{ loc(f.name, locale) }}</span>
                  <span class="ck-d">{{ loc(f.description, locale) }}</span>
                </el-checkbox>
              </el-form-item>
              <el-form-item
                v-else
                :label="loc(f.name, locale)"
                :prop="f.id"
                :error="srvErr(f.id)"
                :class="{ span2: f.id === 'harmonyBundleName' }"
              >
                <el-input
                  :id="`f-app-${f.id}`"
                  v-model.trim="(form.appOptions[f.id] as string)"
                  class="mono-input"
                  :placeholder="placeholderFor(f.id)"
                  data-clarity-mask="true"
                  v-bind="aria(f.id)"
                  spellcheck="false"
                />
                <div v-if="f.id === 'harmonyBundleName'" class="hint">{{ t('app.harmonyGuardHint') }}</div>
                <template #error="{ error }"><div :id="`err-app-${f.id}`" class="field-err">{{ error }}</div></template>
              </el-form-item>
            </template>
          </div>
        </div>
      </template>

      <!-- 附带移动端（addon）模式 -->
      <template v-if="!standalone">
        <div class="grid2">
          <template v-for="f in primaryFields" :key="f.id">
            <el-form-item
              :label="f.id === 'appName' ? t('app.appNameLabel') : f.id === 'apiBaseUrl' ? t('app.apiUrlLabel') : loc(f.name, locale)"
              :prop="f.id"
              :error="srvErr(f.id)"
              :class="{ span2: f.id === 'apiBaseUrl' }"
            >
              <el-input
                v-if="f.id === 'appName'"
                id="f-app-appName"
                :model-value="form.appOptions.appName"
                :placeholder="placeholderFor(f.id)"
                data-clarity-mask="true"
                v-bind="aria(f.id)"
                @update:model-value="onAppNameInput"
              />
              <el-input
                v-else-if="f.id === 'appSlug'"
                id="f-app-appSlug"
                v-model.trim="form.appOptions.appSlug"
                class="mono-input"
                :placeholder="placeholderFor(f.id)"
                data-clarity-mask="true"
                v-bind="aria(f.id)"
                spellcheck="false"
                @input="manual.appSlug = true"
              />
              <el-input
                v-else
                :id="`f-app-${f.id}`"
                v-model.trim="(form.appOptions[f.id] as string)"
                class="mono-input"
                :placeholder="placeholderFor(f.id)"
                data-clarity-mask="true"
                v-bind="aria(f.id)"
                spellcheck="false"
              />
              <template #error="{ error }"><div :id="`err-app-${f.id}`" class="field-err">{{ error }}</div></template>
            </el-form-item>
          </template>
        </div>

        <div v-if="collapsedFields.length" class="addon-adv">
          <button
            type="button"
            class="fold-inline"
            data-testid="toggle-app-advanced"
            :aria-expanded="expanded"
            @click="expanded = !expanded"
          >
            <span>{{ t('app.addonAdvancedToggle', { n: collapsedFields.length }) }}</span>
            <span aria-hidden="true">{{ expanded ? '▾' : '▸' }}</span>
          </button>

          <div v-show="expanded" class="grid2 addon-adv-grid" data-testid="app-advanced-panel">
            <template v-for="f in collapsedFields" :key="f.id">
              <el-form-item v-if="f.type === 'boolean'" :prop="f.id" class="span2 check-item">
                <el-checkbox v-model="(form.appOptions[f.id] as boolean)" class="clean-check">
                  <span class="ck-n">{{ loc(f.name, locale) }}</span>
                  <span class="ck-d">{{ loc(f.description, locale) }}</span>
                </el-checkbox>
              </el-form-item>
              <el-form-item v-else-if="f.type === 'enum'" :label="t('app.adapterLabel')" :prop="f.id" :error="srvErr(f.id)" class="span2">
                <el-select :id="`f-app-${f.id}`" v-model="(form.appOptions[f.id] as string)" style="width: 100%">
                  <el-option v-for="v in f.values ?? []" :key="v.id" :value="v.id" :label="adapterLabel(v.id, v.name)" />
                </el-select>
                <template #error="{ error }"><div :id="`err-app-${f.id}`" class="field-err">{{ error }}</div></template>
              </el-form-item>
              <el-form-item
                v-else
                :label="loc(f.name, locale)"
                :prop="f.id"
                :error="srvErr(f.id)"
                :class="{ span2: f.id === 'harmonyBundleName' }"
              >
                <el-input
                  :id="`f-app-${f.id}`"
                  v-model.trim="(form.appOptions[f.id] as string)"
                  class="mono-input"
                  :placeholder="placeholderFor(f.id)"
                  data-clarity-mask="true"
                  v-bind="aria(f.id)"
                  spellcheck="false"
                />
                <div v-if="f.id === 'harmonyBundleName'" class="hint">{{ t('app.harmonyGuardHint') }}</div>
                <template #error="{ error }"><div :id="`err-app-${f.id}`" class="field-err">{{ error }}</div></template>
              </el-form-item>
            </template>
          </div>
        </div>
      </template>
    </el-form>
  </div>
</template>

<style scoped>
.app-form-wrap {
  display: flex;
  flex-direction: column;
}

.sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.sec-head.sep-top {
  margin-top: 24px;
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
}

.af :deep(.el-form-item) {
  margin-bottom: 14px;
  scroll-margin-top: 72px;
}

.af :deep(.el-form-item__label) {
  font-size: 12px;
  font-weight: 500;
  color: var(--faint);
  line-height: 1.4;
  margin-bottom: 4px;
  padding-right: 0;
}

.af :deep(.el-form-item__content) {
  flex-direction: column;
  align-items: stretch;
}

.af :deep(.el-input__wrapper) {
  min-height: 34px;
}

.is-primary :deep(.el-input__wrapper) {
  box-shadow: inset 0 -1px 0 0 var(--ink);
}

.mono-input :deep(.el-input__inner) {
  font-family: var(--mono);
  font-size: 13px;
  color: var(--ink);
}

.muted {
  opacity: 0.65;
}

.grid2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 24px;
}

.span2 {
  grid-column: 1 / -1;
}

@media (max-width: 520px) {
  .grid2 {
    grid-template-columns: 1fr;
  }
  .span2 {
    grid-column: auto;
  }
}

.field-err {
  font-size: 12px;
  line-height: 1.45;
  color: var(--danger);
  padding-top: 4px;
}

.hint {
  font-size: 12px;
  color: var(--faint);
  line-height: 1.45;
  padding-top: 3px;
}

/* 后端适配：与 01 工程形态同构的底线标签 */
.adapter-tabs {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 24px;
  border-bottom: 1px solid var(--line);
  width: 100%;
}

.adapter-tab.el-radio {
  position: relative;
  height: auto;
  margin: 0;
  padding: 2px 0 8px;
  white-space: nowrap;
}

.adapter-tab.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  background: var(--accent-rule);
}

.adapter-tab :deep(.el-radio__input) {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.adapter-tab :deep(.el-radio__label) {
  padding: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--mute);
}

.adapter-tab.active :deep(.el-radio__label) {
  color: var(--ink);
  font-weight: 600;
}

.compliance-fields {
  margin-top: 4px;
}

.fold-inline {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 2px 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  color: var(--ink);
  cursor: pointer;
}

.fold-inline:hover {
  color: var(--sun-pale);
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
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  color: var(--sun-pale);
  cursor: pointer;
}

.restore:hover {
  text-decoration: underline;
}

.addon-adv {
  padding-top: 2px;
}

.addon-adv-grid {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.check-item {
  margin-bottom: 6px !important;
}

.clean-check.el-checkbox {
  height: auto;
  align-items: flex-start;
  white-space: normal;
}

.clean-check :deep(.el-checkbox__input) {
  margin-top: 2px;
}

.clean-check :deep(.el-checkbox__label) {
  display: flex;
  flex-direction: column;
  gap: 2px;
  white-space: normal;
  line-height: 1.4;
}

.ck-n {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
}

.ck-d {
  font-size: 12px;
  color: var(--faint);
  font-weight: 400;
}
</style>
