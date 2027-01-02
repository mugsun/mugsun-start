<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { currentDatabaseMeta, currentTypeMeta, form, metadata, removeModule, toRequest } from '@/lib/store'
import { databaseImpacts, type Impact } from '@/lib/capabilities'
import { loc } from '@/lib/l10n'

const props = withDefaults(defineProps<{ nonNativeOnly?: boolean }>(), { nonNativeOnly: false })
const emit = defineEmits<{ switched: [] }>()
const { locale, t } = useI18n()
const allRows = computed(() => metadata.value ? databaseImpacts(toRequest(), metadata.value) : [])
const rows = computed(() => (props.nonNativeOnly ? allRows.value.filter((r) => r.status !== 'native') : allRows.value))
const visible = computed(() => Boolean(currentDatabaseMeta.value) && (!props.nonNativeOnly || rows.value.length > 0))
const marks = { native: '✓', fallback: '⚠', external_required: '⚒', unsupported: '×' }
const accepted = ref<Impact['id'][]>([])
watch(() => form.database, () => { accepted.value = [] })
function switchDatabase() {
  form.database = 'postgresql'
  emit('switched')
}
</script>

<template>
  <section v-if="visible" class="impacts" data-testid="db-impact" aria-live="polite">
    <h3>{{ t('impact.title') }} · {{ loc(currentDatabaseMeta.name, locale) }}</h3>
    <p v-if="!rows.length && currentTypeMeta?.supportsStarters">{{ t('guide.noStorage') }}</p>
    <div v-for="row in rows" :key="row.id" class="impact" :data-impact="row.id" :data-status="row.status">
      <div class="label">
        <strong>{{ t('impact.feature.' + row.id) }}</strong>
        <span><span aria-hidden="true">{{ marks[row.status] }}</span> {{ t('impact.status.' + row.status) }}</span>
      </div>
      <p>{{ loc(row.message, locale) }}</p>
      <button v-if="row.actions.includes('remove_module')" type="button" @click="removeModule(row.id)">
        {{ t('impact.remove.' + row.id) }}
      </button>
      <button
        v-if="row.actions.includes('keep_fallback')" type="button"
        :disabled="accepted.includes(row.id)" @click="accepted.push(row.id)"
      >
        {{ t(accepted.includes(row.id) ? 'impact.kept' : 'impact.keep') }}
      </button>
    </div>
    <button v-if="rows.some(row => row.actions.includes('switch_pg'))" type="button" data-testid="switch-pg" @click="switchDatabase">
      {{ t('impact.switch') }} →
    </button>
  </section>
</template>

<style scoped>
.impacts {
  background: var(--well);
  border-left: 3px solid var(--sun);
  padding: 16px 20px;
  margin-top: 20px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--ink);
  overflow-wrap: anywhere;
}
h3 { margin: 0; font-size: 15px; }
.impact { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line); }
.label { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 6px; }
.label > span { color: var(--warn-text); font-weight: 600; }
[data-status="native"] .label > span { color: var(--ink); }
p { color: var(--faint); margin: 4px 0 0; }
button {
  appearance: none;
  margin-right: 16px;
  padding: 6px 0;
  border: 0;
  background: transparent;
  color: var(--warn-text);
  text-decoration: underline;
  text-underline-offset: 3px;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
button:disabled { text-decoration: none; color: var(--faint); cursor: default; }
.impacts > button { margin-top: 10px; }
</style>
