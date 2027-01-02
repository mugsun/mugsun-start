<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Metadata } from '@/api/types'
import { loc } from '@/lib/l10n'
import { capabilities } from '@/lib/capabilities'
import { goals, recommend, requirements, scales, scenarios, type Answers } from '@/lib/recommender'
import { form, currentDatabaseMeta, currentTypeMeta, isMobileOnly } from '@/lib/store'
import DbImpactCard from './DbImpactCard.vue'

const props = defineProps<{ meta: Metadata; active: boolean }>()
const showSkills = defineModel<boolean>('showSkills', { required: true })
const emit = defineEmits<{ expert: [] }>()
const { t, locale } = useI18n()
const steps = ['goal', 'scale', 'requirement', 'database', 'extras'] as const
const index = ref(0)
const step = computed(() => steps[index.value])
const heading = ref<HTMLElement>()
function navigate(i: number) {
  index.value = i
  nextTick(() => heading.value?.focus())
}

const goal = ref<Answers['goal']>('admin')
const scale = ref<Answers['scale']>('small')
const requirement = ref<Answers['requirement']>('none')
const database = ref('auto')
const scenario = ref<Answers['scenario']>('custom')
const service = computed(() => currentTypeMeta.value?.supportsStarters)
const plan = computed(() => recommend(props.meta, {
  goal: goal.value, scale: scale.value, requirement: requirement.value, database: database.value,
  scenario: scenario.value, modules: form.modules, starters: form.starters,
  includeApp: form.includeApp, showSkills: showSkills.value
}))
const question = computed(() => {
  if (step.value !== 'extras') return step.value
  return isMobileOnly.value ? 'mobile' : service.value ? 'service' : 'extras'
})

// Expert edits, presets and shared links take priority over automatic suggestions.
watch(() => props.active, (active) => {
  if (!active) return
  if (form.projectType !== plan.value.request.projectType ||
    (form.projectType === 'fullstack' && (goal.value === 'webMobile') !== form.includeApp)) {
    goal.value = isMobileOnly.value ? 'mobile' : service.value ? 'service' :
      form.projectType === 'backend' ? 'backend' : form.includeApp ? 'webMobile' : 'admin'
  }
  if (form.database !== plan.value.request.database && !isMobileOnly.value) database.value = form.database
  const selected = plan.value.request.starters
  if (selected && (form.starters.length !== selected.length || form.starters.some(id => !selected.includes(id)))) {
    scenario.value = 'custom'
  }
}, { immediate: true })

function chooseGoal(id: Answers['goal']) {
  if (goal.value === 'webMobile' && id === 'admin') form.includeApp = false
  goal.value = id
  const req = plan.value.request
  form.projectType = req.projectType
  if (req.includeApp !== undefined) form.includeApp = req.includeApp
  if (req.database) form.database = req.database
}
function chooseDatabase(id: string) {
  database.value = id
  const db = plan.value.request.database
  if (db) form.database = db
}
function chooseRequirement(id: Answers['requirement']) {
  requirement.value = id
  chooseDatabase(database.value)
}
function chooseScenario(id: keyof typeof scenarios) {
  scenario.value = id
  form.starters = plan.value.request.starters ?? []
}
function toggleApp() {
  form.includeApp = !form.includeApp
  if (form.includeApp && goal.value === 'admin') goal.value = 'webMobile'
  if (!form.includeApp && goal.value === 'webMobile') goal.value = 'admin'
}
</script>

<template>
  <div class="wizard" data-testid="guided-wizard">
    <nav :aria-label="t('guide.progress')">
      <button
        v-for="(part, i) in steps" :key="part" type="button" :data-step="part"
        :aria-current="i === index ? 'step' : undefined" @click="navigate(i)"
      >
        <span>0{{ i + 1 }}</span>{{ t('guide.steps.' + part) }}
      </button>
    </nav>
    <div class="spread">
      <section class="panel">
        <h2 ref="heading" tabindex="-1">{{ t('guide.questions.' + question) }}</h2>
        <div v-if="step === 'goal'" class="choices">
          <button v-for="id in goals" :key="id" type="button" :aria-pressed="goal === id" :data-goal="id" @click="chooseGoal(id)">
            {{ t('guide.goals.' + id) }}
          </button>
        </div>
        <div v-else-if="step === 'scale'" class="choices">
          <button v-for="id in scales" :key="id" type="button" :aria-pressed="scale === id" :data-scale="id" @click="scale = id">
            {{ t('guide.scales.' + id) }}
          </button>
        </div>
        <div v-else-if="step === 'requirement'" class="choices">
          <button
            v-for="id in requirements" :key="id" type="button"
            :aria-pressed="requirement === id" :data-requirement="id" @click="chooseRequirement(id)"
          >
            {{ t('guide.requirements.' + id) }}
          </button>
        </div>
        <template v-else-if="step === 'database'">
          <p v-if="isMobileOnly">{{ t('guide.noDb') }}</p>
          <div v-else class="choices">
            <button type="button" data-db="auto" :aria-pressed="database === 'auto'" @click="chooseDatabase('auto')">
              {{ t('guide.auto') }}
            </button>
            <button
              v-for="db in meta.databases" :key="db.id" type="button"
              :data-db="db.id" :aria-pressed="database === db.id" @click="chooseDatabase(db.id)"
            >
              {{ loc(db.name, locale) }}
              <small v-if="capabilities(db).xinchuang">{{ t('guide.domestic') }}</small>
            </button>
          </div>
        </template>
        <template v-else>
          <template v-if="service">
            <p v-if="scenario === 'custom'">{{ t('guide.custom') }}</p>
            <div class="choices">
              <button
                v-for="(ids, id) in scenarios" :key="id" type="button" :aria-pressed="scenario === id"
                :data-scene="id" @click="chooseScenario(id)"
              >
                {{ t('guide.scenes.' + id) }}
                <small>{{ ids.filter(key => meta.starters.some(s => s.id === key)).join(' · ') }}</small>
              </button>
            </div>
          </template>
          <p v-else-if="isMobileOnly">{{ form.appOptions.appName }} · {{ form.appOptions.adapter }}</p>
          <div v-else class="choices">
            <label v-for="mod in meta.modules" :key="mod.id">
              <input v-model="form.modules" type="checkbox" :value="mod.id" :data-module="mod.id">
              {{ loc(mod.name, locale) }}
            </label>
            <label v-if="currentTypeMeta?.supportsAppAddon">
              <input type="checkbox" :checked="form.includeApp" @change="toggleApp">
              {{ t('guide.addApp') }}
            </label>
          </div>
          <label class="skills">
            <input v-model="showSkills" type="checkbox" data-testid="show-skills">
            {{ t('guide.skills') }}
          </label>
        </template>

        <DbImpactCard v-if="active && index >= 3 && currentTypeMeta?.supportsDatabase" @switched="database = form.database" />
        <div class="actions">
          <button v-if="index" type="button" @click="navigate(index - 1)">← {{ t('guide.prev') }}</button>
          <button v-if="index < 4" class="next" type="button" data-testid="wizard-next" @click="navigate(index + 1)">{{ t('guide.next') }} →</button>
          <button v-else class="next" type="button" @click="emit('expert')">{{ t('guide.review') }} →</button>
        </div>
      </section>
      <aside aria-live="polite">
        <h3>{{ t('guide.result') }}</h3>
        <strong>{{ loc(currentTypeMeta?.name, locale) }}</strong>
        <p v-if="!isMobileOnly">{{ loc(currentDatabaseMeta?.name, locale) }}</p>
        <p v-if="service">{{ form.starters.join(' · ') }}</p>
        <p v-else-if="!isMobileOnly">{{ [...form.modules, ...(form.includeApp ? ['mugsun-app'] : [])].join(' · ') }}</p>
        <h3>{{ t('guide.why') }}</h3>
        <ul>
          <li v-for="(reason, i) in plan.reasons" :key="i">{{ loc(reason, locale) }}</li>
        </ul>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.wizard {
  width: 100%;
  max-width: 1080px;
  color: var(--ink);
  padding: 22px 0 36px;
  font-size: 15px;
  line-height: 1.5;
}
nav, .choices, .spread { display: grid; }
nav { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
button {
  appearance: none;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 0;
  text-align: left;
  cursor: pointer;
}
nav button {
  border-top: 3px solid var(--line-2);
  color: var(--faint);
  font-size: 14px;
  font-weight: 600;
  padding: 10px 0;
}
nav span { margin-right: 10px; font-family: var(--mono); font-size: 12px; }
nav [aria-current], nav button:hover { border-color: var(--sun); color: var(--ink); }
nav [aria-current] span { color: var(--sun-pale); }
.spread { grid-template-columns: minmax(0, 1.8fr) minmax(0, 1fr); gap: 6%; margin-top: 28px; }
h2 { margin: 0 0 24px; font-size: clamp(23px, 2.3vw, 31px); line-height: 1.25; letter-spacing: -0.025em; }
h2:focus { outline: none; }
.choices { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 22px; }
.choices button, label {
  display: block;
  font-weight: 600;
  border-bottom: 1px solid var(--line-2);
  padding: 17px 12px;
  text-align: left;
  overflow-wrap: anywhere;
}
.choices button::before {
  content: '';
  display: inline-block;
  width: 8px;
  height: 8px;
  margin: 0 10px 1px 0;
  border: 1px solid var(--faint);
  border-radius: 50%;
}
.choices button[aria-pressed="true"]::before { border-color: var(--ink); background: var(--ink); }
.choices :is(button, label):hover { background: var(--well); }
.choices [aria-pressed="true"], label:has(:checked) {
  background: var(--well);
  box-shadow: inset 3px 0 var(--sun);
}
small { display: block; font-size: 12px; font-weight: 400; color: var(--faint); margin: 4px 0 0 20px; }
label { display: flex; gap: 10px; align-items: center; cursor: pointer; }
input { width: 16px; height: 16px; flex: none; margin: 0; accent-color: var(--ink); }
.skills { margin-top: 18px; font-size: 14px; }
aside { padding: 0 0 0 28px; border-left: 1px solid var(--line-2); font-size: 14px; overflow-wrap: anywhere; }
aside strong { font-size: 20px; }
aside p { margin: 4px 0; color: var(--faint); }
h3 { font-size: 13px; margin: 24px 0 10px; color: var(--sun-pale); }
h3:first-child { margin-top: 0; }
ul { margin: 0; padding: 0 0 0 18px; }
li { padding-left: 4px; margin: 10px 0; }
li::marker { color: var(--sun-pale); }
.actions { display: flex; align-items: center; margin-top: 28px; gap: 12px; font-size: 14px; }
.next { margin-left: auto; padding: 12px 22px; background: var(--btn-bg); color: var(--btn-fg); font-weight: 600; }
.next:hover { background: var(--btn-hover); }
@media (max-width: 820px) {
  .spread { grid-template-columns: minmax(0, 1fr); gap: 28px; margin-top: 18px; }
  aside { border: 0; padding: 20px; background: var(--well); }
  nav span { display: block; }
}
@media (max-width: 580px) {
  nav { gap: 6px; }
  nav button { font-size: 12px; overflow-wrap: anywhere; }
  .choices { grid-template-columns: minmax(0, 1fr); }
  .choices button, label { padding-block: 13px; }
}
</style>
