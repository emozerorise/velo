<template>
  <section class="space-y-3">
    <label class="flex items-center justify-between gap-3">
      <span>{{ t('asr.mode') }}</span>
      <select v-model="mode" class="field" :disabled="store.isRunning">
        <option value="auto">{{ t('asr.recommended') }}</option>
        <option value="speed">{{ t('asr.speed') }}</option>
        <option value="detail">{{ t('asr.detail') }}</option>
        <option value="manual">{{ t('asr.manual') }}</option>
      </select>
    </label>
    <label
      v-if="mode !== 'manual' || options.model !== 'typhoon'"
      class="flex items-center justify-between gap-3"
    >
      <span>{{ t('transcript.spokenLanguage') }}</span>
      <select v-model="config.language" class="field" @change="persist">
        <option
          v-for="lang in TRANSCRIPT_LANGUAGES"
          :key="lang.code"
          :value="lang.code"
        >
          {{ t(lang.key) }}
        </option>
      </select>
    </label>
    <label
      v-if="mode === 'manual'"
      class="flex items-center justify-between gap-3"
    >
      <span>{{ t('asr.model') }}</span>
      <select v-model="options.model" class="field" @change="persist">
        <option value="whisper">Whisper Turbo</option>
        <option value="typhoon">Typhoon Edge · CPU</option>
      </select>
    </label>
    <p v-if="mode !== 'manual'" class="text-xs text-fg/65">
      {{ t('asr.auto') }}
    </p>
    <div class="rounded-xl border border-fg/10 p-3 space-y-2 text-xs">
      <div class="flex items-center justify-between gap-2">
        <strong>{{ t('asr.machine') }}</strong>
        <button v-if="store.measuring" @click="store.stopMeasure()">
          {{ t('transcript.cancel') }}
        </button>
        <button
          v-else
          :disabled="store.isRunning || store.isDownloading"
          @click="store.measure(true)"
        >
          {{ t('asr.retest') }}
        </button>
      </div>
      <p v-if="store.measuring" role="status">{{ t('asr.measuring') }}</p>
      <p v-if="store.measureError" role="alert">{{ t('asr.measureFailed') }}</p>
      <template v-if="profile">
        <div class="text-fg/75 leading-relaxed">
          <p>
            {{ profile.cpu }} · {{ profile.cores }}C / {{ profile.logical }}T
          </p>
          <p>
            RAM {{ gb(profile.ram) }} · {{ t('asr.available') }}
            {{ gb(profile.available) }}
          </p>
          <p>
            GPU · {{ profile.gpu?.[0] || t('asr.noGpu') }}
            <span v-if="profile.gpu">{{
              profile.shared
                ? t('asr.shared')
                : profile.gpu[1]
                  ? 'VRAM ' + gb(profile.gpu[1])
                  : ''
            }}</span>
          </p>
        </div>
        <table
          v-if="profile.trials.length"
          class="w-full tabular-nums text-left"
        >
          <thead class="text-fg/60">
            <tr>
              <th>{{ (profile.sample_ms / 1000).toFixed(1) }} s</th>
              <th class="text-right">{{ t('asr.duration') }}</th>
              <th class="text-right">{{ t('asr.peak') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in profile.trials"
              :key="r.model + r.device + r.threads"
              class="border-t border-fg/10"
            >
              <td class="py-1">
                {{ name(r.model) }} · {{ r.device.toUpperCase() }}
                {{ r.device === 'cpu' ? r.threads + 'T' : '' }}
              </td>
              <td class="text-right">
                {{
                  r.ok ? (r.ms / 1000).toFixed(2) + ' s' : t('asr.unavailable')
                }}
              </td>
              <td class="text-right">
                {{ r.peak ? Math.round(r.peak / 1048576) + ' MiB' : '—' }}
              </td>
            </tr>
          </tbody>
        </table>
        <p v-else>{{ t('asr.installFirst') }}</p>
      </template>
      <p class="text-accent">
        {{ t('asr.next') }} · {{ name(store.choice.model) }} ·
        {{ store.choice.device.toUpperCase() }}
        {{
          store.choice.device === 'cpu' && store.choice.threads
            ? store.choice.threads + 'T'
            : ''
        }}
      </p>
      <button
        v-if="
          store.choice.model === 'whisper' &&
          store.engine &&
          !store.engine.ready &&
          !store.isDownloading
        "
        @click="store.downloadModel(false)"
      >
        {{ t('transcript.download') }} Whisper Turbo
      </button>
    </div>
    <div
      class="rounded-lg border border-fg/10 p-3 flex flex-wrap items-center justify-between gap-3"
    >
      <p class="text-xs text-fg/70">{{ t('asr.edgeHelp') }}</p>
      <span
        v-if="store.engine?.typhoon_ready"
        class="text-xs text-accent shrink-0"
        >{{ t('asr.ready') }}</span
      >
      <button v-else-if="store.isDownloading" @click="store.cancelDownload()">
        {{ t('transcript.cancel') }}
        {{
          Math.round(
            (100 * store.downloaded) / Math.max(1, store.downloadTotal),
          )
        }}%
      </button>
      <button
        v-else
        :disabled="!store.engine"
        @click="store.downloadModel(true)"
      >
        {{ t('asr.download') }}
      </button>
      <template v-if="store.engine?.typhoon_managed">
        <button
          v-if="!confirmRemove"
          :disabled="store.isRunning || store.isDownloading"
          @click="confirmRemove = true"
        >
          {{ t('settings.modelRemove') }}
        </button>
        <template v-else>
          <button class="text-danger" @click="remove">
            {{ t('settings.modelRemoveYes') }}
          </button>
          <button @click="confirmRemove = false">
            {{ t('settings.modelRemoveNo') }}
          </button>
        </template>
      </template>
    </div>
    <label v-if="mode === 'manual'" class="flex items-center justify-between">
      <span>{{ t('asr.threads') }}</span>
      <select v-model="options.threads" class="field" @change="persist">
        <option :value="null">
          {{ t('settings.transcriptionDevice.auto') }}
        </option>
        <option :value="2">2</option>
        <option :value="4">4</option>
      </select>
    </label>
    <label class="flex gap-2 items-center"
      ><input v-model="options.vad" type="checkbox" @change="persist" />{{
        t('asr.vad')
      }}</label
    >
    <p class="text-xs text-fg/55">{{ t('asr.quiet') }}</p>
    <div class="border-t border-fg/10 pt-3 space-y-2">
      <label class="flex items-center gap-2"
        ><input v-model="options.enabled" type="checkbox" @change="persist" />{{
          t('asr.dictionary')
        }}</label
      >
      <p class="text-xs text-fg/60">{{ t('asr.help') }}</p>
      <textarea
        v-model="draft"
        :aria-label="t('asr.dictionary')"
        class="field w-full resize-y leading-5"
        rows="5"
        placeholder="Workflow = เวิร์กโฟลว์ | เวิร์คโฟลว์"
        @input="message = null"
      />
      <div class="flex gap-2 flex-wrap">
        <button @click="preset">{{ t('asr.preset') }}</button>
        <button @click="file?.click()">{{ t('asr.import') }}</button>
        <input
          ref="file"
          hidden
          type="file"
          accept=".json,application/json"
          @change="load"
        />
        <button @click="download">{{ t('asr.export') }}</button>
        <button class="ml-auto text-accent" @click="apply">
          {{ t('asr.apply') }}
        </button>
      </div>
      <p v-if="message" role="status" class="text-xs text-fg/75">
        {{ t(message) }}
      </p>
      <p
        v-else-if="draft !== formatTerms(options.dictionary)"
        class="text-xs text-accent"
      >
        {{ t('asr.pending') }}
      </p>
    </div>
  </section>
</template>
<script setup lang="ts">
import { ref, computed } from 'vue';
import { save as saveDialog } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';
import { useI18n } from '@/composables/useI18n';
import {
  TRANSCRIPT_LANGUAGES,
  useTranscriptStore,
} from '@/stores/transcriptStore';
import type { TranscriptSettings } from '@/types/settings';
import { defaults, parseTerms, formatTerms, dictionary } from '@/utils/asr';

import { modeFor, type Mode } from '@/utils/asrProfile';
const props = defineProps<{
  settings: TranscriptSettings;
  save: () => Promise<boolean>;
}>();
const { t } = useI18n();
const store = useTranscriptStore();
const confirmRemove = ref(false);
async function remove() {
  confirmRemove.value = false;
  await store.removeModel(true);
}
const fallback = ref(defaults());
const options = computed(() => props.settings.asr ?? fallback.value);
const config = computed(() => props.settings);
const profile = computed(() => store.profile);
const gb = (n: number) => (n / 1073741824).toFixed(1) + ' GiB';
const name = (model: string) =>
  model === 'typhoon' ? 'Typhoon Edge' : 'Whisper Turbo';
const mode = computed<Mode>({
  get: () => modeFor(options.value),
  set(value) {
    const previous = store.choice.model;
    options.value.mode = value;
    options.value.model = value === 'manual' ? previous : 'auto';
    void persist();
  },
});
const draft = ref(formatTerms(options.value.dictionary));
const file = ref<HTMLInputElement>();
const message = ref<'asr.invalid' | 'asr.failed' | 'asr.saved' | null>(null);
async function persist() {
  const target = props.settings;
  target.asr = options.value;
  message.value = (await props.save()) ? null : 'asr.failed';
}
async function apply() {
  try {
    const terms = parseTerms(draft.value);
    options.value.dictionary = terms;
    options.value.enabled = terms.length > 0;
    draft.value = formatTerms(terms);
    await persist();
    if (!message.value) message.value = 'asr.saved';
  } catch {
    message.value = 'asr.invalid';
  }
}
function preset() {
  try {
    const merged = parseTerms(draft.value);
    const existing = new Set(merged.map((term) => term.text.toLowerCase()));
    draft.value = formatTerms(
      dictionary([
        ...merged,
        ...parseTerms().filter(
          (term) => !existing.has(term.text.toLowerCase()),
        ),
      ]),
    );
    message.value = null;
  } catch {
    message.value = 'asr.invalid';
  }
}
async function load() {
  const input = file.value;
  const source = input?.files?.[0];
  if (!source || !input) return;
  input.value = '';
  try {
    if (source.size > 100000) throw new Error('File too large');
    draft.value = formatTerms(dictionary(JSON.parse(await source.text())));
    message.value = null;
  } catch {
    message.value = 'asr.invalid';
  }
}
async function download() {
  try {
    const data = JSON.stringify(parseTerms(draft.value), null, 2);
    const path = await saveDialog({
      defaultPath: 'velo-dictionary.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (path) await writeTextFile(path, data);
  } catch {
    message.value = 'asr.failed';
  }
}
</script>
<style scoped>
.field,
button {
  background: rgb(128 128 128 / 0.12);
  border: 1px solid rgb(128 128 128 / 0.2);
  border-radius: 8px;
  font-size: 12px;
  padding: 6px 10px;
}
button {
  flex-shrink: 0;
}
button:hover {
  background: rgb(128 128 128 / 0.24);
}
button:disabled {
  opacity: 0.5;
}
</style>
