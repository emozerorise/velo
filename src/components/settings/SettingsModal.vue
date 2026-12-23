<template>
  <BaseModal
    :is-open="settingsStore.isMediaInfoOpen ? false : settingsStore.isSettingsOpen"
    :title="t('settings.title')"
    @close="closeSettings"
  >
    <template #layout>
      <div class="preferences text-sm">
        <nav :aria-label="t('settings.title')" class="bg-chrome">
          <h2 class="font-semibold text-lg">{{ t('settings.title') }}</h2>
          <div class="categories">
            <button
              v-for="tab in tabs"
              :key="tab.id"
              :aria-pressed="activeTab === tab.id"
              class="flex items-center gap-3 rounded-xl px-3 py-2.5 text-fg/75 hover:bg-fg/5 hover:text-fg"
              @click="activeTab = tab.id"
            >
              <component :is="tab.icon" :size="17" aria-hidden="true" />
              {{ tab.name }}
            </button>
          </div>
        </nav>
        <section class="flex min-h-0 min-w-0 flex-col" aria-labelledby="category-title">
          <header class="flex items-center justify-between border-b border-fg/10">
            <h3 id="category-title" class="text-xl font-semibold">
              {{ tabs.find(tab => tab.id === activeTab)?.name }}
            </h3>
            <button
              :aria-label="t('common.close')"
              class="rounded-full p-2 text-fg/65 hover:bg-fg/10 hover:text-fg"
              @click="closeSettings"
            >
              <X :size="19" />
            </button>
          </header>
          <div :key="activeTab" class="options overflow-y-auto">
            <!-- Tab Content: General -->
            <div v-if="activeTab === 'general'" class="basic">
              <!-- Interface Language -->
              <label class="setting-row">
                <div>
                  <span class="font-medium text-fg/90">{{ t('settings.language') }}</span>
                  <span class="block mt-1 text-[13px] text-fg/65">{{ t('settings.languageDesc') }}</span>
                </div>
                <select
                  v-model="localSettings.general.language"
                  class="bg-inset/40 border border-fg/15 rounded-lg px-3 py-1.5 text-xs text-fg outline-none"
                  @change="save"
                >
                  <option v-for="option in SUPPORTED_LOCALES" :key="option.code" :value="option.code">
                    {{ option.label }}
                  </option>
                </select>
              </label>

              <fieldset class="py-5 min-w-0">
                <legend class="float-left w-full mb-3 font-medium">{{ t('settings.theme') }}</legend>
                <div class="grid grid-cols-3 gap-3 clear-both">
                  <label v-for="theme in themes" :key="theme" class="theme cursor-pointer">
                    <span class="preview" :class="theme" aria-hidden="true">
                      <span></span>
                    </span>
                    <span class="flex items-center justify-center gap-2 pt-2 text-[13px]">
                      <input
                        v-model="localSettings.general.theme"
                        type="radio"
                        name="appearance"
                        class="accent-blue-500"
                        :value="theme"
                        @change="save"
                      />
                      {{ t(`settings.theme.${theme}`) }}
                    </span>
                  </label>
                </div>
              </fieldset>

              <!-- Remember Playback Position -->
              <label class="setting-row">
                <div>
                  <span class="font-medium text-fg/90">{{ t('settings.resume') }}</span>
                  <span class="block mt-1 text-[13px] text-fg/65">{{ t('settings.resumeDesc') }}</span>
                </div>
                <input
                  v-model="localSettings.general.remember_playback_position"
                  type="checkbox"
                  role="switch"
                  @change="save"
                />
              </label>

              <!-- Auto-Play Next -->
              <label class="setting-row">
                <div>
                  <span class="font-medium text-fg/90">{{ t('settings.autoPlayNext') }}</span>
                  <span class="block mt-1 text-[13px] text-fg/65">{{ t('settings.autoPlayNextDesc') }}</span>
                </div>
                <input
                  v-model="localSettings.general.auto_play_next"
                  type="checkbox"
                  role="switch"
                  @change="save"
                />
              </label>
            </div>

            <!-- Tab Content: Video -->
            <div v-if="activeTab === 'video'" class="basic">
              <!-- Hardware Acceleration -->
              <label class="setting-row">
                <div>
                  <span class="font-medium text-fg/90">{{ t('settings.hwaccel') }}</span>
                  <span class="block mt-1 text-[13px] text-fg/65">{{ t('settings.hwaccelDesc') }}</span>
                </div>
                <input
                  v-model="localSettings.video.hardware_acceleration"
                  type="checkbox"
                  role="switch"
                  @change="save"
                />
              </label>

              <!-- Aspect Ratio -->
              <label class="setting-row">
                <div>
                  <span class="font-medium text-fg/90">{{ t('settings.aspectRatio') }}</span>
                  <span class="block mt-1 text-[13px] text-fg/65">{{ t('settings.aspectRatioDesc') }}</span>
                </div>
                <select
                  v-model="localSettings.video.default_aspect_ratio"
                  class="bg-inset/40 border border-fg/15 rounded-lg px-3 py-1.5 text-xs text-fg outline-none"
                  @change="save"
                >
                  <option value="auto">{{ t('settings.aspect.auto') }}</option>
                  <option value="16:9">{{ t('settings.aspect.16:9') }}</option>
                  <option value="4:3">{{ t('settings.aspect.4:3') }}</option>
                  <option value="2.35:1">{{ t('settings.aspect.2.35:1') }}</option>
                </select>
              </label>
            </div>

            <!-- Tab Content: Subtitles -->
            <div v-if="activeTab === 'subtitles'" class="basic">
              <!-- Auto Load External -->
              <label class="setting-row">
                <div>
                  <span class="font-medium text-fg/90">{{ t('settings.autoLoadSubs') }}</span>
                  <span class="block mt-1 text-[13px] text-fg/65">{{ t('settings.autoLoadSubsDesc') }}</span>
                </div>
                <input
                  v-model="localSettings.subtitle.auto_load_external"
                  type="checkbox"
                  role="switch"
                  @change="save"
                />
              </label>

              <!-- Font Size -->
              <label class="setting-row">
                <div>
                  <span class="font-medium text-fg/90">{{ t('settings.subFontSize') }}</span>
                  <span class="block mt-1 text-[13px] text-fg/65">{{ t('settings.subFontSizeDesc') }}</span>
                </div>
                <input
                  v-model.number="localSettings.subtitle.font_size"
                  type="number"
                  min="20"
                  max="100"
                  class="w-20 bg-inset/40 border border-fg/15 rounded-lg px-3 py-1 text-xs text-fg outline-none font-mono"
                  @change="save"
                />
              </label>
            </div>

            <!-- Tab Content: Transcription -->
            <div v-if="activeTab === 'transcript'" class="flex flex-col gap-4">
              <AsrSettings :settings="localSettings.transcript" :save="save" />
              <TranscriptionDeviceSettings v-if="localSettings.transcript.asr?.model !== 'typhoon'" />
            </div>

            <!-- Tab Content: AI -->
            <div v-if="activeTab === 'ai'" class="flex flex-col gap-4">
              <!-- Provider -->
              <div class="flex items-center justify-between">
                <div>
                  <span class="font-medium text-fg/90">{{ t('settings.aiProvider') }}</span>
                  <span class="block text-xs text-fg/50">{{ t('settings.aiProviderDesc') }}</span>
                </div>
                <select
                  v-model="providerSelection"
                  class="bg-inset/40 border border-fg/15 rounded-lg px-3 py-1.5 text-xs text-fg outline-none"
                  @change="onProviderChange"
                >
                  <option value="ollama">{{ t('settings.aiProvider.ollama') }}</option>
                  <option value="openai">{{ t('settings.aiProvider.openai') }}</option>
                  <option value="deepseek">{{ t('settings.aiProvider.deepseek') }}</option>
                  <option value="igenco">IGENCO</option>
                  <option value="custom">{{ t('settings.aiProvider.custom') }}</option>
                </select>
              </div>

              <p v-if="providerSelection === 'deepseek'" class="text-xs text-fg/55 leading-relaxed">
                {{ t('settings.aiDeepSeekHint') }}
              </p>
              <p v-if="providerSelection === 'custom'" class="text-xs text-fg/55 leading-relaxed">
                {{ t('settings.aiCustomHint') }}
              </p>

              <!-- Server Address -->
              <div class="flex items-center justify-between gap-4">
                <div class="min-w-0">
                  <span class="font-medium text-fg/90">{{ t('settings.aiBaseUrl') }}</span>
                  <span class="block text-xs text-fg/50">{{ t('settings.aiBaseUrlDesc') }}</span>
                </div>
                <input
                  v-model="localSettings.summary.base_url"
                  :readonly="providerSelection === 'igenco'"
                  :placeholder="providerSelection === 'custom' ? 'https://your-server.example/v1' : undefined"
                  type="text"
                  spellcheck="false"
                  class="w-52 shrink-0 bg-inset/40 border border-fg/15 rounded-lg px-3 py-1.5 text-xs text-fg outline-none font-mono"
                  @change="saveProviderAddress"
                />
              </div>

              <!-- Model, offered from what the server actually has -->
              <div class="flex flex-col gap-2">
                <div class="min-w-0">
                  <span class="font-medium text-fg/90">{{ t('settings.aiModel') }}</span>
                  <span class="block text-xs text-fg/50">{{ t('settings.aiModelDesc') }}</span>
                </div>
                <div class="flex items-start gap-2 min-w-0">
                  <ModelPicker
                    :key="`${localSettings.summary.provider}:${localSettings.summary.base_url}`"
                    :model="localSettings.summary.model"
                    :models="summaryStore.models"
                    :disabled="testing"
                    @change="saveModel"
                  />
                  <button
                    class="px-3 py-1.5 rounded-lg bg-fg/[0.07] hover:bg-fg/[0.12] text-fg/80 text-xs transition-colors"
                    :disabled="testing"
                    @click="testConnection"
                  >
                    {{ testing ? t('settings.aiTesting') : t('settings.aiTest') }}
                  </button>
                </div>
              </div>

              <p
                v-if="testResult"
                class="text-xs break-words"
                :class="testOk ? 'text-success' : 'text-danger/90'"
              >
                {{ testResult }}
              </p>

              <!-- Write-only: a saved key becomes a status chip, never a
                   populated password field that could leak back into the webview. -->
              <div>
                <span class="font-medium text-fg/90">{{ t('settings.aiKey') }}</span>
                <span class="block text-xs text-fg/50 mb-1.5">{{ t('settings.aiKeyDesc') }}</span>

                <div
                  v-if="summaryStore.status?.has_key && !replacingKey"
                  class="flex items-center justify-between gap-3 rounded-lg border border-green-500/20 bg-green-500/[0.07] px-3 py-2"
                >
                  <span class="min-w-0 text-xs text-success truncate">
                    {{ t('settings.aiKeySaved', { host: providerHost }) }}
                  </span>
                  <button
                    v-if="providerSelection === 'deepseek'"
                    class="shrink-0 text-xs text-accent"
                    :disabled="keyBusy"
                    @click="replacingKey = true"
                  >{{ t('settings.replaceKey') }}</button>
                  <button
                    class="shrink-0 text-xs text-fg/55 hover:text-danger transition-colors"
                    :disabled="keyBusy"
                    @click="clearApiKey"
                  >
                    {{ keyBusy ? t('settings.aiKeyClearing') : t('settings.aiKeyClear') }}
                  </button>
                </div>

                <form v-else class="flex items-center gap-1.5" @submit.prevent="saveApiKey">
                  <input
                    v-model="apiKeyDraft"
                    type="password"
                    autocomplete="new-password"
                    spellcheck="false"
                    :placeholder="t('settings.aiKeyPlaceholder')"
                    class="min-w-0 flex-1 bg-inset/40 border border-fg/15 rounded-lg px-3 py-1.5 text-xs text-fg outline-none font-mono placeholder:text-fg/25"
                  />
                  <button
                    type="submit"
                    class="shrink-0 px-3 py-1.5 rounded-lg bg-fg/[0.07] hover:bg-fg/[0.12] disabled:opacity-40 text-fg/80 text-xs transition-colors"
                    :disabled="keyBusy || !apiKeyDraft.trim()"
                  >
                    {{ keyBusy ? t('settings.aiKeySaving') : t('settings.aiKeySave') }}
                  </button>
                </form>

                <p
                  v-if="providerSelection === 'deepseek' && (replacingKey || !summaryStore.status?.has_key)"
                  class="mt-1 text-xs text-fg/60"
                >{{ t('settings.verify') }}</p>
                <button
                  v-if="replacingKey"
                  :disabled="keyBusy"
                  class="mt-1 text-xs text-accent"
                  @click="cancelReplacement"
                >{{ t('transcript.cancel') }}</button>
                <p v-if="keyError" class="mt-1.5 text-xs text-danger/90 break-words">
                  {{ keyError }}
                </p>
              </div>

              <!-- Summary Language -->
              <div class="flex items-center justify-between">
                <div>
                  <span class="font-medium text-fg/90">{{ t('settings.aiLanguage') }}</span>
                  <span class="block text-xs text-fg/50">{{ t('settings.aiLanguageDesc') }}</span>
                </div>
                <select
                  v-model="localSettings.summary.language"
                  class="bg-inset/40 border border-fg/15 rounded-lg px-3 py-1.5 text-xs text-fg outline-none"
                  @change="save"
                >
                  <option v-for="option in SUMMARY_LANGUAGES" :key="option.code" :value="option.code">
                    {{ t(option.key) }}
                  </option>
                </select>
              </div>

              <!-- Context Window -->
              <div class="flex items-center justify-between gap-4">
                <div class="min-w-0">
                  <span class="font-medium text-fg/90">{{ t('settings.aiContext') }}</span>
                  <span class="block text-xs text-fg/50">{{ t('settings.aiContextDesc') }}</span>
                </div>
                <input
                  v-model.number="localSettings.summary.context_tokens"
                  type="number"
                  min="2048"
                  max="131072"
                  step="2048"
                  class="w-24 shrink-0 bg-inset/40 border border-fg/15 rounded-lg px-3 py-1 text-xs text-fg outline-none font-mono"
                  @change="save"
                />
              </div>

              <!-- Extra Instructions -->
              <div>
                <span class="font-medium text-fg/90">{{ t('settings.aiInstructions') }}</span>
                <span class="block text-xs text-fg/50 mb-1.5">
                  {{ t('settings.aiInstructionsDesc') }}
                </span>
                <textarea
                  v-model="localSettings.summary.instructions"
                  rows="2"
                  :placeholder="t('settings.aiInstructionsPlaceholder')"
                  class="w-full bg-inset/40 border border-fg/15 rounded-lg px-3 py-2 text-xs text-fg outline-none resize-none placeholder:text-fg/25"
                  @change="save"
                />
              </div>

              <p
                class="text-xs leading-relaxed"
                :class="isRemoteProvider ? 'text-amber-500/90' : 'text-fg/40'"
              >
                {{
                  isRemoteProvider
                    ? t('settings.aiPrivacyRemote', { host: providerHost })
                    : t('settings.aiPrivacyLocal')
                }}
              </p>

            </div>
            <UpdateSection v-if="activeTab === 'updates'" />
            <FontSettings v-if="activeTab === 'typography' && settingsStore.isSettingsOpen" />
          </div>
        </section>
      </div>
    </template>
  </BaseModal>
</template>

<script setup lang="ts">
import { Settings2, Video, Captions, AudioLines, Sparkles, RefreshCw, Type, X } from '@lucide/vue';
import { ref, reactive, computed, watch } from 'vue';
import BaseModal from '@/components/common/BaseModal.vue';
import UpdateSection from '@/components/updates/UpdateSection.vue';
import FontSettings from './FontSettings.vue';
import AsrSettings from './AsrSettings.vue';
import TranscriptionDeviceSettings from './TranscriptionDeviceSettings.vue';
import ModelPicker from './ModelPicker.vue';
import { useSettingsStore, type SettingsTab } from '@/stores/settingsStore';
import type { AppSettings } from '@/types/settings';
import { useI18n, SUPPORTED_LOCALES } from '@/composables/useI18n';
import { useSummaryStore, SUMMARY_LANGUAGES } from '@/stores/summaryStore';
import { providerHost as hostFor, providerIsRemote } from '@/utils/providerLocation';
import { selectSummaryProvider } from '@/utils/summaryProviders';

const settingsStore = useSettingsStore();
const summaryStore = useSummaryStore();
const { t } = useI18n();
const activeTab = computed<SettingsTab>({
  get: () => settingsStore.activeTab,
  set: (tab) => (settingsStore.activeTab = tab),
});
const testing = ref(false);
const testOk = ref(false);
const testResult = ref<string | null>(null);
const apiKeyDraft = ref('');
const keyBusy = ref(false);
const replacingKey = ref(false);
function cancelReplacement() {
  replacingKey.value = false;
  apiKeyDraft.value = '';
  keyError.value = null;
}
function keyMessage(message: string | null) {
  if (message?.includes('Could not read the saved API key') || message?.includes('keychain')) return t('settings.access');
  if (providerSelection.value === 'deepseek' && message?.includes('API key was rejected')) return t('settings.rejected');
  return message ?? '';
}
const keyError = ref<string | null>(null);

const providerHost = computed(() => hostFor(localSettings.summary.base_url));
const isRemoteProvider = computed(() => providerIsRemote(localSettings.summary.base_url));

const providerSelection = computed({
  get: () => localSettings.summary.provider,
  set: (provider: string) => {
    localSettings.summary = selectSummaryProvider(localSettings.summary, provider);
  },
});

async function onProviderChange() {
  summaryStore.models = [];
  testResult.value = null;
  replacingKey.value = false;
  apiKeyDraft.value = '';
  keyError.value = null;
  await save();
  await summaryStore.refreshStatus();
}

async function saveProviderAddress() {
  summaryStore.models = [];
  testResult.value = null;
  await save();
  await summaryStore.refreshStatus();
}

/// The backend probes with the settings on disk, so this saves first.
async function testConnection() {
  testing.value = true;
  testResult.value = null;
  summaryStore.models = [];
  if (!(await save())) {
    testing.value = false;
    testOk.value = false;
    testResult.value = t('asr.failed');
    return;
  }

  try {
    testOk.value = await summaryStore.probe();
    testResult.value = testOk.value
      ? t('settings.aiFound', { count: summaryStore.models.length })
      : keyMessage(summaryStore.error);
  } finally {
    testing.value = false;
    void summaryStore.refreshStatus();
  }
}

async function saveApiKey() {
  const key = apiKeyDraft.value;
  if (!key.trim()) return;

  keyBusy.value = true;
  keyError.value = null;
  if (!(await save())) {
    keyError.value = t('asr.failed');
    keyBusy.value = false;
    return;
  }
  if (await summaryStore.setApiKey(key)) {
    replacingKey.value = false;
    testResult.value = null;
    apiKeyDraft.value = '';
  } else {
    keyError.value = keyMessage(summaryStore.error);
  }
  keyBusy.value = false;
}

async function clearApiKey() {
  keyBusy.value = true;
  keyError.value = null;
  await save();

  if (!(await summaryStore.clearApiKey())) {
    keyError.value = keyMessage(summaryStore.error);
  }
  keyBusy.value = false;
}

function closeSettings() {
  replacingKey.value = false;
  apiKeyDraft.value = '';
  keyError.value = null;
  settingsStore.isSettingsOpen = false;
}

// Computed so the labels follow a language change made in this very modal.
const themes = ['light', 'dark', 'system'] as const;
const tabs = computed<{ id: SettingsTab; name: string; icon: typeof Settings2 }[]>(() => [
  { id: 'general', name: t('settings.tab.general'), icon: Settings2 },
  { id: 'typography', name: t('settings.tab.typography'), icon: Type },
  { id: 'transcript', name: t('settings.tab.transcript'), icon: AudioLines },
  { id: 'ai', name: t('settings.tab.ai'), icon: Sparkles },
  { id: 'video', name: t('settings.tab.video'), icon: Video },
  { id: 'subtitles', name: t('settings.tab.subtitles'), icon: Captions },
  { id: 'updates', name: t('settings.tab.updates'), icon: RefreshCw },
]);

const localSettings = reactive<AppSettings>(JSON.parse(JSON.stringify(settingsStore.settings)));

watch(
  () => settingsStore.settings,
  (newVal) => {
    Object.assign(localSettings, JSON.parse(JSON.stringify(newVal)));
  }
);

function save(): Promise<boolean> {
  return settingsStore.saveSettings(localSettings);
}

async function saveModel(model: string) {
  localSettings.summary.model = model;
  if (await save()) await summaryStore.refreshStatus();
}
</script>

<style scoped>
.preferences {
  display: grid;
  grid-template-columns: 210px minmax(0, 1fr);
  height: min(570px, 100vh - 36px);
  --pad: clamp(18px, 3vw, 32px);
}
nav { padding: 0 14px 16px; overflow: auto; }
h2, header { height: 74px; flex: none; }
h2 { display: flex; align-items: center; padding-left: 12px; }
header { margin: 0 var(--pad); }
.categories { display: grid; gap: 4px; }
.categories button[aria-pressed="true"] {
  background: rgb(var(--velo-fg) / .09);
  color: rgb(var(--velo-fg));
  font-weight: 600;
}
.options { padding: 22px var(--pad) 28px; overflow-wrap: anywhere; }
.basic { margin-top: -18px; }
.setting-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding: 20px 0;
}
.basic > * + * { border-top: 1px solid rgb(var(--velo-fg) / .09); }
.options :is(select, textarea, input:not([type=radio],[type=checkbox])) {
  max-width: 100%;
  background: rgb(var(--velo-fg) / .045);
  border: 1px solid rgb(var(--velo-fg) / .14);
  border-radius: 10px;
  font-size: 13px;
  min-height: 36px;
}
.options select { min-width: 120px; cursor: pointer; }
.options option { background: rgb(var(--velo-surface)); }
.preferences :focus-visible { outline: 2px solid rgb(var(--velo-accent)); outline-offset: 2px; }
.options :deep(input[type=checkbox]) {
  appearance: none;
  width: 38px;
  height: 22px;
  padding: 3px;
  flex: none;
  background: rgb(var(--velo-fg) / .3);
  border-radius: 20px;
  cursor: pointer;
}
.options :deep(input[type=checkbox]::before) {
  content: "";
  display: block;
  background: white;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  transition: transform .15s;
}
.options :deep(input[type=checkbox]:checked) { background: #3478ed; }
.options :deep(input[type=checkbox]:checked::before) { transform: translateX(16px); }
.options :deep(input[type=checkbox]:disabled) { opacity: .5; cursor: default; }
.preview {
  display: block;
  padding: 12px 12px 0;
  background: #dedee2;
  border-radius: 12px;
  border: 1px solid rgb(var(--velo-fg) / .12);
  overflow: hidden;
}
.preview > span {
  display: block;
  height: 70px;
  padding: 15px 0 0 30%;
  background: linear-gradient(90deg,#f2f2f4 24%,white 24%);
  border-radius: 7px 7px 0 0;
  box-shadow: 0 0 8px #0001;
}
.preview > span::before, .preview > span::after {
  content: "";
  display: block;
  width: 54%;
  height: 5px;
  background: #93939b;
  border-radius: 4px;
}
.preview > span::after {
  width: 84%;
  margin-top: 10px;
  opacity: .45;
  box-shadow: 0 10px #93939b, 0 20px #93939b;
}
.preview.dark { background: #141415; }
.preview.dark > span { background: linear-gradient(90deg,#202022 24%,#333335 24%); }
.preview.system { background: linear-gradient(90deg,#dedee2 50%,#141415 50%); }
.preview.system > span { background: linear-gradient(90deg,#f2f2f4 24%,white 24% 50%,#333335 50%); }
.theme:has(:checked) .preview { outline: 2px solid rgb(var(--velo-accent)); outline-offset: 2px; }
@media (max-width: 760px) {
  .preferences { grid-template-columns: minmax(0,1fr); grid-template-rows: auto 1fr; }
  nav { padding: 10px; }
  h2 { display: none; }
  header { height: 56px; }
  .categories { display: flex; flex-wrap: wrap; }
  .categories button { padding: 6px 9px; gap: 6px; }
}
@media (max-width: 520px) {
  .categories svg { display: none; }
  .options > div > .justify-between { flex-wrap: wrap; }
  .preview { padding: 6px 6px 0; }
  .preview > span { height: 56px; }
}
</style>
