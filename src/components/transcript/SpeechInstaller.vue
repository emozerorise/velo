<template>
  <section v-if="store.engine || store.isDownloading" class="installer" :aria-label="t('install.title')">
    <div v-if="store.isDownloading" class="space-y-2" role="status">
      <div class="row">
        <strong>{{ store.installStep }} {{ activeName }}</strong>
        <button type="button" data-testid="cancel-install" @click="store.cancelDownload()">{{ t('transcript.cancel') }}</button>
      </div>
      <progress class="w-full h-2 block" :aria-label="activeName" :value="store.downloadTotal ? percent : undefined" max="100" />
      <small>{{ percent === 100 ? t('install.checking') : t('transcript.downloading') }} · {{ percent }}% · {{ formatBytes(store.downloaded) }} / {{ formatBytes(store.downloadTotal) }}</small>
    </div>
    <div v-else-if="home && !missing.length" class="row">
      <span class="inline-flex items-center gap-2"><Check :size="16" />{{ t('install.ready') }}</span>
      <button type="button" @click="settings.openSettings('transcript')">{{ t('install.manage') }}</button>
    </div>
    <template v-else>
      <div v-if="!only" class="row">
        <strong>{{ t('install.title') }}</strong>
        <button
          v-if="missing.length === 2" type="button" data-testid="install-both" class="primary"
          :disabled="store.isRunning" @click="store.installModels(missing)">
          {{ t('install.both') }} · {{ formatBytes(total) }}
        </button>
      </div>
      <small v-if="!only && missing.length">{{ t('install.hint') }}</small>
      <div v-for="model in models" :key="model" class="row model">
        <div>
          <strong>{{ names[model] }}</strong>
          <small>{{ t(model === 'typhoon' ? 'install.typhoon' : 'install.whisper') }} · {{ formatBytes(store.modelBytes(model)) }}</small>
        </div>
        <button
          v-if="!store.modelReady(model)" type="button" :data-testid="only ? 'download-speech' : 'install-' + model"
          :class="{primary: !!only || missing.length === 1}" :disabled="store.isRunning"
          :aria-label="t('install.one') + ' ' + names[model]" @click="store.downloadModel(model === 'typhoon')">
          {{ store.failedInstall === model ? t('library.retry') : t('install.one') }}
        </button>
        <div v-else class="flex gap-2 items-center flex-wrap">
          <span class="inline-flex items-center gap-1 text-xs"><Check :size="14" />{{ t('asr.ready') }}</span>
          <template v-if="manage && (model === 'typhoon' ? store.engine?.typhoon_managed : store.engine?.model_managed)">
            <button v-if="confirm !== model" type="button" :disabled="store.isRunning" @click="confirm = model">{{ t('settings.modelRemove') }}</button>
            <template v-else>
              <button type="button" class="text-danger" :disabled="store.isRunning" @click="remove(model)">{{ t('settings.modelRemoveYes') }}</button>
              <button type="button" @click="confirm = null">{{ t('settings.modelRemoveNo') }}</button>
            </template>
          </template>
        </div>
      </div>
      <small v-if="manage && store.engine?.ready && !store.engine.model_managed">{{ t('settings.modelExternal') }} · {{ t('settings.modelExternalDesc') }}</small>
      <small v-if="manage && confirm">{{ t('settings.modelRemoveDesc') }}</small>
      <div v-if="store.modelError && (!only || store.failedInstall === only)" role="alert" class="text-danger break-words">
        <details v-if="store.failedInstall"><summary>{{ t('install.error') }}</summary>{{ store.modelError }}</details>
        <span v-else>{{ store.modelError }}</span>
      </div>
    </template>
  </section>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { Check } from '@lucide/vue';
import { useTranscriptStore, type SpeechModel } from '@/stores/transcriptStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useI18n } from '@/composables/useI18n';
import { useToast } from '@/composables/useToast';
import { formatBytes } from '@/utils/formatters';

const props = defineProps<{ home?: boolean; manage?: boolean; only?: SpeechModel }>();
const store = useTranscriptStore();
const settings = useSettingsStore();
const { t } = useI18n();
const { showToast } = useToast();
const names = { whisper: 'Whisper Turbo', typhoon: 'Typhoon Edge' };
const models = computed<SpeechModel[]>(() => props.only ? [props.only] : ['whisper', 'typhoon']);
const missing = computed(() => models.value.filter(model => !store.modelReady(model)));
const total = computed(() => missing.value.reduce((sum, model) => sum + store.modelBytes(model), 0));
const activeName = computed(() => store.installing ? names[store.installing] : t('install.title'));
const percent = computed(() => Math.min(100, Math.floor(100 * store.downloaded / Math.max(1, store.downloadTotal))));
const confirm = ref<SpeechModel | null>(null);
async function remove(model: SpeechModel) {
  confirm.value = null;
  const freed = await store.removeModel(model === 'typhoon');
  if (freed > 0) showToast(t('settings.modelRemoved', { size: formatBytes(freed) }));
}
</script>
<style scoped>
.installer { @apply w-full rounded-2xl border border-fg/10 bg-fg/[.025] text-left text-sm text-fg px-4 py-3; }
.row { @apply flex flex-wrap items-center justify-between gap-2; }
.row + .model, small + .model { @apply mt-2 pt-2 border-t border-fg/10; }
strong { @apply font-semibold; }
small { @apply block text-xs leading-relaxed text-fg/65; }
button { @apply rounded-full px-3 py-1.5 text-xs font-medium bg-fg/[.07] hover:bg-fg/10 disabled:opacity-50 focus-visible:outline-accent; }
.primary { @apply bg-fg text-surface hover:bg-fg/90; }
progress { accent-color: rgb(var(--velo-accent)); }
</style>
