<script setup lang="ts">
import { ref, reactive, computed, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowDown, ArrowRight } from '@element-plus/icons-vue'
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

const props = withDefaults(defineProps<{ standalone?: boolean }>(), { standalone: false })
const { t, te, locale } = useI18n()
const formRef = ref<FormInstance>()
const errors = reactive<Record<string, boolean>>({})

const expanded = computed({
  get: () => (props.standalone ? uiState.mobileAdvanced : uiState.addonAdvanced),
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
    if (f.type === 'boolean') continue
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
    const first = appOptionFields.value.find((f) => badFields.includes(f.id))
    if (first) await focusField(first.id)
  }
  return badFields.length
}

async function focusFirstServerError(): Promise<boolean> {
  const first = appOptionFields.value.find((f) => srvErr(f.id))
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
      <!-- 独立 mobile-app 形态：3 个核心配置 + 可折叠工程标识与上架合规 (8) -->
      <template v-if="standalone">
        <div class="group-head">
          <h2 class="group-title">{{ t('app.sectionTitle') }}</h2>
          <span class="group-meta">{{ form.appOptions.appSlug || 'mugsun-app' }}</span>
        </div>

        <el-form-item :label="t('app.appNameLabel')" prop="appName" :error="srvErr('appName')">
          <el-input
            id="f-app-appName"
            :model-value="form.appOptions.appName"
            :placeholder="t('app.appNamePlaceholder')"
            v-bind="aria('appName')"
            @update:model-value="onAppNameInput"
          />
          <template #error="{ error }"><div id="err-app-appName" class="field-err">{{ error }}</div></template>
        </el-form-item>

        <el-form-item v-if="adapterField" :label="t('app.adapterLabel')" prop="adapter" :error="srvErr('adapter')">
          <el-radio-group
            id="f-app-adapter"
            v-model="form.appOptions.adapter"
            class="adapter-seg"
            :aria-label="t('app.adapterLabel')"
          >
            <el-radio
              v-for="v in adapterField.values ?? []"
              :key="v.id"
              :value="v.id"
              class="adapter-opt"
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
            v-bind="aria('apiBaseUrl')"
            spellcheck="false"
          />
          <div v-if="form.appOptions.adapter === 'mock'" class="hint">{{ t('app.apiUrlMockHint') }}</div>
          <template #error="{ error }"><div id="err-app-apiBaseUrl" class="field-err">{{ error }}</div></template>
        </el-form-item>

        <button
          type="button"
          class="fold-row"
          data-testid="toggle-app-advanced"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          <span>{{ t('app.advancedToggle', { n: collapsedFields.length }) }}</span>
          <el-icon :size="12" aria-hidden="true">
            <ArrowDown v-if="expanded" />
            <ArrowRight v-else />
          </el-icon>
        </button>

        <div v-show="expanded" class="adv-panel" data-testid="app-advanced-panel">
          <div class="sub-group-title">{{ t('app.groupIdentity') }}</div>
          <el-form-item prop="appSlug" :error="srvErr('appSlug')" class="full-label">
            <template #label>
              <span class="label-row">
                <label for="f-app-appSlug">{{ loc(fieldMap.get('appSlug')?.name, locale) }}</label>
                <el-button v-if="manual.appSlug" link type="primary" class="restore" @click="restoreAppSlug">
                  {{ t('form.restore') }}
                </el-button>
              </span>
            </template>
            <el-input
              id="f-app-appSlug"
              v-model.trim="form.appOptions.appSlug"
              class="mono-input"
              v-bind="aria('appSlug')"
              spellcheck="false"
              @input="manual.appSlug = true"
            />
            <template #error="{ error }"><div id="err-app-appSlug" class="field-err">{{ error }}</div></template>
          </el-form-item>

          <slot name="extra-identity" />

          <div class="sub-group-title sub-sep">{{ t('app.groupCompliance') }}</div>
          <div class="grid2">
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
      <template v-else>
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
                v-bind="aria(f.id)"
                @update:model-value="onAppNameInput"
              />
              <el-input
                v-else-if="f.id === 'appSlug'"
                id="f-app-appSlug"
                v-model.trim="form.appOptions.appSlug"
                class="mono-input"
                :placeholder="placeholderFor(f.id)"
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
            <el-icon :size="12" aria-hidden="true">
              <ArrowDown v-if="expanded" />
              <ArrowRight v-else />
            </el-icon>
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
}

.af :deep(.el-form-item) {
  margin-bottom: 10px;
  scroll-margin-top: 72px;
}

.af :deep(.el-form-item__label) {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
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

.mono-input :deep(.el-input__inner) {
  font-family: var(--mono);
  font-size: 13px;
  color: var(--text-1);
}

.muted {
  opacity: 0.7;
}

.grid2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 10px;
}

.span2 {
  grid-column: 1 / -1;
}

@media (max-width: 480px) {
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
  color: var(--el-color-danger);
  padding-top: 3px;
}

.hint {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.45;
  padding-top: 3px;
}

.adapter-seg {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  padding: 3px;
  border-radius: 7px;
  background: var(--bg-muted);
  gap: 2px;
  width: 100%;
}

.adapter-opt.el-radio {
  margin: 0;
  width: 100%;
  height: 30px;
  padding: 0 6px;
  border-radius: 5px;
  border: 1px solid transparent;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
}

.adapter-opt.active {
  background: var(--bg);
  border-color: var(--border);
}

.adapter-opt :deep(.el-radio__input) {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.adapter-opt :deep(.el-radio__label) {
  padding: 0;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
}

.adapter-opt.active :deep(.el-radio__label) {
  color: var(--text-1);
  font-weight: 600;
}

.adapter-opt:has(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 1px;
}

.fold-row {
  appearance: none;
  margin-top: 6px;
  width: 100%;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
  cursor: pointer;
}

.fold-row:hover {
  border-color: var(--border-hover);
  color: var(--text-1);
}

.fold-inline {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 2px 0;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 500;
  color: var(--brand-accent);
  cursor: pointer;
}

.fold-inline:hover {
  text-decoration: underline;
}

.adv-panel {
  margin-top: 8px;
  padding: 12px;
  border-radius: 6px;
  background: var(--bg);
  border: 1px solid var(--border);
}

.sub-group-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  margin-bottom: 8px;
}

.sub-sep {
  margin-top: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--border-soft);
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
  height: auto;
  padding: 0;
}

.addon-adv {
  padding-top: 2px;
}

.addon-adv-grid {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--border-soft);
}

.check-item {
  margin-bottom: 4px !important;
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
  color: var(--text-1);
}

.ck-d {
  font-size: 12px;
  color: var(--text-3);
  font-weight: 400;
}
</style>
