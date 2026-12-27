<script setup lang="ts">
import { ref, reactive, computed, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowDown, ArrowUp } from '@element-plus/icons-vue'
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

// Standalone mobile-app mode exposes 3 beginner essentials in Step 2;
// Addon mode exposes 3 compact essentials (appName, appSlug, apiBaseUrl) and tucks adapter + platform/compliance into collapse.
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
      <!-- 独立 mobile-app 形态：第 2 步默认只露 3 个基础项 -->
      <template v-if="standalone">
        <el-form-item :label="t('app.appNameLabel')" prop="appName" :error="srvErr('appName')" class="hero-item">
          <el-input
            id="f-app-appName"
            size="large"
            :model-value="form.appOptions.appName"
            :placeholder="t('app.appNamePlaceholder')"
            v-bind="aria('appName')"
            @update:model-value="onAppNameInput"
          />
          <div class="derived-line">
            {{ t('app.appAutoSummary', { slug: form.appOptions.appSlug || '-', dir: form.baseDir || form.appOptions.appSlug || '-' }) }}
          </div>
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
              :class="{ on: form.appOptions.adapter === v.id }"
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
            :placeholder="placeholderFor('apiBaseUrl')"
            v-bind="aria('apiBaseUrl')"
            spellcheck="false"
          />
          <div v-if="form.appOptions.adapter === 'mock'" class="hint">{{ t('app.apiUrlMockHint') }}</div>
          <template #error="{ error }"><div id="err-app-apiBaseUrl" class="field-err">{{ error }}</div></template>
        </el-form-item>

        <!-- 第 3 步：工程标识与上架配置（默认折叠） -->
        <div class="mobile-step3">
          <div class="step3-head">
            <span class="step-num" aria-hidden="true">3</span>
            <h2>{{ t('step.s3Mobile') }}</h2>
            <span class="step-hint">{{ t('step.s3Hint') }}</span>
          </div>

          <button
            type="button"
            class="adv-toggle"
            data-testid="toggle-app-advanced"
            :aria-expanded="expanded"
            @click="expanded = !expanded"
          >
            <span>{{ expanded ? t('app.collapseMobileAdvanced') : t('app.expandMobileAdvanced') }}</span>
            <el-icon :size="12" aria-hidden="true">
              <ArrowUp v-if="expanded" />
              <ArrowDown v-else />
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
        </div>
      </template>

      <!-- 附带移动端（addon）模式：默认只露 3 个基础项，高级/合规入折叠区 -->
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
                :placeholder="placeholderFor(f.id)"
                v-bind="aria(f.id)"
                spellcheck="false"
                @input="manual.appSlug = true"
              />
              <el-input
                v-else
                :id="`f-app-${f.id}`"
                v-model.trim="(form.appOptions[f.id] as string)"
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
            class="adv-toggle"
            data-testid="toggle-app-advanced"
            :aria-expanded="expanded"
            @click="expanded = !expanded"
          >
            <span>{{ expanded ? t('app.collapseAddonAdvanced') : t('app.expandAddonAdvanced') }}</span>
            <el-icon :size="12" aria-hidden="true">
              <ArrowUp v-if="expanded" />
              <ArrowDown v-else />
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
              <el-form-item v-else-if="f.type === 'enum'" :label="t('app.adapterLabel')" :prop="f.id" :error="srvErr(f.id)">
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
.app-form-wrap { display: flex; flex-direction: column; }
.af :deep(.el-form-item) { margin-bottom: 12px; scroll-margin-top: 84px; }
.af :deep(.el-form-item__label) {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
  line-height: 1.4;
  margin-bottom: 5px;
}
.af :deep(.el-form-item__content) { flex-direction: column; align-items: stretch; }
.hero-item :deep(.el-form-item__label) { font-weight: 600; }
.derived-line {
  margin-top: 5px;
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--text-secondary);
}
.muted { opacity: 0.72; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px; }
.span2 { grid-column: 1 / -1; }
@media (max-width: 639px) { .grid2 { grid-template-columns: 1fr; } .span2 { grid-column: auto; } }
.field-err { font-size: 12px; line-height: 1.5; color: var(--el-color-danger); padding-top: 3px; }
.hint { font-size: 12px; color: var(--text-secondary); line-height: 1.45; padding-top: 3px; }

.adapter-seg { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; width: 100%; }
@media (max-width: 560px) { .adapter-seg { grid-template-columns: minmax(0, 1fr); } }
.adapter-opt.el-radio {
  margin: 0;
  width: 100%;
  box-sizing: border-box;
  height: auto;
  padding: 9px 12px;
  border-radius: 8px;
  border: 1px solid var(--border-default);
  background: var(--bg-page);
  justify-content: center;
  white-space: normal;
}
.adapter-opt.el-radio:hover { border-color: var(--border-strong); }
.adapter-opt.on {
  border: 1.5px solid var(--sel-border);
  background: var(--brand-tint);
  padding: 8.5px 11.5px;
}
.adapter-opt :deep(.el-radio__input) { position: absolute; opacity: 0; pointer-events: none; }
.adapter-opt :deep(.el-radio__label) { padding: 0; font-size: 13px; font-weight: 500; text-align: center; }
.adapter-opt:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }

.mobile-step3 {
  margin-top: 20px;
  padding-top: 20px;
  border-top: 1px solid var(--border-subtle);
}
.step3-head { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; margin-bottom: 10px; }
.step-num {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--bg-subtle);
  border: 1px solid var(--border-default);
  color: var(--text-regular);
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.step3-head h2 { font-size: 15px; font-weight: 600; margin: 0; color: var(--text-primary); }
.step-hint { font-size: 12px; color: var(--text-muted); }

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
}
.adv-toggle:hover { text-decoration: underline; }
.adv-panel {
  margin-top: 12px;
  padding: 16px;
  border-radius: 8px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
}
.sub-group-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  margin-bottom: 10px;
}
.sub-sep {
  margin-top: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--border-subtle);
}
.label-row { display: inline-flex; width: 100%; justify-content: space-between; align-items: center; gap: 8px; }
.full-label :deep(.el-form-item__label) { width: 100%; padding-right: 0; }
.restore { font-size: 12px; height: auto; padding: 0; }
.addon-adv { padding-top: 4px; }
.addon-adv-grid { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border-subtle); }
.check-item { margin-bottom: 4px !important; }
.clean-check.el-checkbox { height: auto; align-items: flex-start; white-space: normal; }
.clean-check :deep(.el-checkbox__input) { margin-top: 2px; }
.clean-check :deep(.el-checkbox__label) { display: flex; flex-direction: column; gap: 2px; white-space: normal; line-height: 1.4; }
.ck-n { font-size: 13px; font-weight: 500; color: var(--text-primary); }
.ck-d { font-size: 12px; color: var(--text-secondary); font-weight: 400; }
</style>
