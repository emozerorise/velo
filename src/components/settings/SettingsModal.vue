<template>
  <BaseModal
    :is-open="settingsStore.isMediaInfoOpen ? false : settingsStore.isSettingsOpen"
    :title="t('settings.title')"
    :wide="activeTab === 'typography'"
    @close="closeSettings"
  >
    <div class="flex flex-col gap-6 text-sm">
      <!-- Tabs Navigation -->
      <div class="flex flex-wrap items-center gap-2 border-b border-fg/10 pb-2 text-xs">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          :class="[
            'px-3 py-1.5 rounded-lg transition-colors font-medium',
            activeTab === tab.id
              ? 'bg-blue-600/30 text-accent border border-blue-500/30'
              : 'text-fg/60 hover:text-fg hover:bg-fg/5',
          ]"
          @click="activeTab = tab.id"
        >
          {{ tab.name }}
        </button>
      </div>

      <!-- Tab Content: General -->
      <div v-if="activeTab === 'general'" class="flex flex-col gap-4">
        <!-- Interface Language -->
        <div class="flex items-center justify-between">
          <div>
            <span class="font-medium text-fg/90">{{ t('settings.language') }}</span>
            <span class="block text-xs text-fg/50">{{ t('settings.languageDesc') }}</span>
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
        </div>

        <!-- Theme -->
        <div class="flex items-center justify-between">
          <div>
            <span class="font-medium text-fg/90">{{ t('settings.theme') }}</span>
            <span class="block text-xs text-fg/50">{{ t('settings.themeDesc') }}</span>
          </div>
          <select
            v-model="localSettings.general.theme"
            class="bg-inset/40 border border-fg/15 rounded-lg px-3 py-1.5 text-xs text-fg outline-none"
            @change="save"
          >
            <option value="dark">{{ t('settings.theme.dark') }}</option>
            <option value="light">{{ t('settings.theme.light') }}</option>
            <option value="system">{{ t('settings.theme.system') }}</option>
          </select>
        </div>

        <!-- Remember Playback Position -->
        <div class="flex items-center justify-between">
          <div>
            <span class="font-medium text-fg/90">{{ t('settings.resume') }}</span>
            <span class="block text-xs text-fg/50">{{ t('settings.resumeDesc') }}</span>
          </div>
          <input
            v-model="localSettings.general.remember_playback_position"
            type="checkbox"
            class="w-4 h-4 rounded accent-blue-500"
            @change="save"
          />
        </div>

        <!-- Auto-Play Next -->
        <div class="flex items-center justify-between">
          <div>
            <span class="font-medium text-fg/90">{{ t('settings.autoPlayNext') }}</span>
            <span class="block text-xs text-fg/50">{{ t('settings.autoPlayNextDesc') }}</span>
          </div>
          <input
            v-model="localSettings.general.auto_play_next"
            type="checkbox"
            class="w-4 h-4 rounded accent-blue-500"
            @change="save"
          />
        </div>
      </div>

      <!-- Tab Content: Video -->
      <div v-if="activeTab === 'video'" class="flex flex-col gap-4">
        <!-- Hardware Acceleration -->
        <div class="flex items-center justify-between">
          <div>
            <span class="font-medium text-fg/90">{{ t('settings.hwaccel') }}</span>
            <span class="block text-xs text-fg/50">{{ t('settings.hwaccelDesc') }}</span>
          </div>
          <input
            v-model="localSettings.video.hardware_acceleration"
            type="checkbox"
            class="w-4 h-4 rounded accent-blue-500"
            @change="save"
          />
        </div>

        <!-- Aspect Ratio -->
        <div class="flex items-center justify-between">
          <div>
            <span class="font-medium text-fg/90">{{ t('settings.aspectRatio') }}</span>
            <span class="block text-xs text-fg/50">{{ t('settings.aspectRatioDesc') }}</span>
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
        </div>
      </div>

      <!-- Tab Content: Subtitles -->
      <div v-if="activeTab === 'subtitles'" class="flex flex-col gap-4">
        <!-- Auto Load External -->
        <div class="flex items-center justify-between">
          <div>
            <span class="font-medium text-fg/90">{{ t('settings.autoLoadSubs') }}</span>
            <span class="block text-xs text-fg/50">{{ t('settings.autoLoadSubsDesc') }}</span>
          </div>
          <input
            v-model="localSettings.subtitle.auto_load_external"
            type="checkbox"
            class="w-4 h-4 rounded accent-blue-500"
            @change="save"
          />
        </div>

        <!-- Font Size -->
        <div class="flex items-center justify-between">
          <div>
            <span class="font-medium text-fg/90">{{ t('settings.subFontSize') }}</span>
            <span class="block text-xs text-fg/50">{{ t('settings.subFontSizeDesc') }}</span>
          </div>
          <input
            v-model.number="localSettings.subtitle.font_size"
            type="number"
            min="20"
            max="100"
            class="w-20 bg-inset/40 border border-fg/15 rounded-lg px-3 py-1 text-xs text-fg outline-none font-mono"
            @change="save"
          />
        </div>
      </div>

      <!-- Tab Content: Transcription -->
      <div v-if="activeTab === 'transcript'" class="flex flex-col gap-4">
        <AsrSettings :settings="localSettings.transcript" :save="save" />
        <TranscriptionDeviceSettings v-if="localSettings.transcript.asr?.model !== 'typhoon'" />
        <div class="flex items-start justify-between gap-4">
          <div class="min-w-0">
            <span class="font-medium text-fg/90">Whisper Turbo</span>
            <span class="block text-xs text-fg/50">{{ modelStatus }}</span>
            <span v-if="isExternalModel" class="block text-xs text-fg/40 mt-1">
              {{ t('settings.modelExternalDesc') }}
            </span>
          </div>

          <!-- Two-step rather than a dialog: half a gigabyte is worth a
               confirmation, but not a modal on top of a modal. -->
          <div v-if="canRemoveModel" class="shrink-0">
            <button
              v-if="!confirmingRemove"
              class="px-3 py-1.5 rounded-lg bg-fg/[0.07] hover:bg-fg/[0.12] text-fg/80 text-xs transition-colors"
              @click="confirmingRemove = true"
            >
              {{ t('settings.modelRemove') }}
            </button>

            <div v-else class="flex items-center gap-1.5">
              <button
                class="px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-danger text-xs font-medium transition-colors"
                @click="removeModel"
              >
                {{ t('settings.modelRemoveYes') }}
              </button>
              <button
                class="px-3 py-1.5 rounded-lg bg-fg/[0.07] hover:bg-fg/[0.12] text-fg/80 text-xs transition-colors"
                @click="confirmingRemove = false"
              >
                {{ t('settings.modelRemoveNo') }}
              </button>
            </div>
          </div>
        </div>

        <p v-if="canRemoveModel" class="text-xs text-fg/40 leading-relaxed">
          {{ t('settings.modelRemoveDesc') }}
        </p>

        <p v-if="transcriptStore.modelError" class="text-xs text-danger/90 break-words">
          {{ transcriptStore.modelError }}
        </p>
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
  </BaseModal>
</template>

<script setup lang="ts">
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
import { useTranscriptStore } from '@/stores/transcriptStore';
import { useSummaryStore, SUMMARY_LANGUAGES } from '@/stores/summaryStore';
import { useToast } from '@/composables/useToast';
import { formatBytes } from '@/utils/formatters';
import { providerHost as hostFor, providerIsRemote } from '@/utils/providerLocation';
import { selectSummaryProvider } from '@/utils/summaryProviders';

const settingsStore = useSettingsStore();
const transcriptStore = useTranscriptStore();
const summaryStore = useSummaryStore();
const { t } = useI18n();
const { showToast } = useToast();
const activeTab = computed<SettingsTab>({
  get: () => settingsStore.activeTab,
  set: (tab) => (settingsStore.activeTab = tab),
});
const confirmingRemove = ref(false);

const isExternalModel = computed(
  () => transcriptStore.engine?.ready === true && !transcriptStore.engine.model_managed
);

// Only the app's own downloaded copy may be deleted; an override points at a
// file the user owns.
const canRemoveModel = computed(() => transcriptStore.engine?.model_managed === true);

const modelStatus = computed(() => {
  const engine = transcriptStore.engine;
  if (!engine || !engine.ready) return t('settings.modelAbsent');
  if (!engine.model_managed) return t('settings.modelExternal');
  return t('settings.modelDownloaded', { size: formatBytes(engine.model_bytes) });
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

async function removeModel() {
  confirmingRemove.value = false;
  const freed = await transcriptStore.removeModel();
  if (freed > 0) {
    showToast(t('settings.modelRemoved', { size: formatBytes(freed) }));
  }
}

// Computed so the labels follow a language change made in this very modal.
const tabs = computed<{ id: SettingsTab; name: string }[]>(() => [
  { id: 'general', name: t('settings.tab.general') },
  { id: 'video', name: t('settings.tab.video') },
  { id: 'subtitles', name: t('settings.tab.subtitles') },
  { id: 'transcript', name: t('settings.tab.transcript') },
  { id: 'ai', name: t('settings.tab.ai') },
  { id: 'updates', name: t('settings.tab.updates') },
  { id: 'typography', name: t('settings.tab.typography') },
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
