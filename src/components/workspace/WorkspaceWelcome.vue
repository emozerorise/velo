<template>
  <div data-testid="workspace-welcome" class="welcome flex-1 min-h-0 overflow-y-auto text-center">
    <div class="welcome-body">
      <div class="welcome-mark" aria-hidden="true">
        <span class="wave"><i v-for="(h, i) in heights" :key="i" :style="{height: h + 'px'}" /></span>
        <span class="file"><FileAudio :size="31" :stroke-width="1.55" /></span>
        <span class="wave"><i v-for="(h, i) in heights" :key="i" :style="{height: h + 'px'}" /></span>
      </div>
      <h1>{{ t('workspace.welcomeTitle') }}</h1>
      <p class="intro">{{ t('workspace.welcomeDescription') }}</p>
      <button
        ref="openButton" data-testid="welcome-open-file" class="welcome-open reader-primary"
        @click="openFileDialog">
        <CirclePlus :size="18" aria-hidden="true" />{{ t('workspace.openAudioVideo') }}
      </button>
      <p class="hint">{{ t('workspace.dropHint') }} <span>MP3 · MP4 · WAV · {{ t('workspace.moreFormats') }}</span></p>
      <SpeechInstaller home class="mt-5" />
      <ol v-if="!speech.engine || (speech.engine.ready && speech.engine.typhoon_ready && !speech.isDownloading)" class="welcome-steps">
        <li v-for="step in steps" :key="step.title">
          <strong><component :is="step.icon" :size="17" aria-hidden="true" />{{ t(step.title) }}</strong>
          <p>{{ t(step.description) }}</p>
        </li>
      </ol>
      <p class="manual">{{ t('workspace.manualOnly') }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import SpeechInstaller from '@/components/transcript/SpeechInstaller.vue';
import { useTranscriptStore } from '@/stores/transcriptStore';
import { ref } from 'vue';
import { FileAudio, FileText, AudioLines, CirclePlus } from '@lucide/vue';
import { useI18n } from '@/composables/useI18n';
import { useKeyboardShortcuts } from '@/composables/useKeyboardShortcuts';
const speech = useTranscriptStore();
const { t } = useI18n();
const { openFileDialog } = useKeyboardShortcuts();
const openButton = ref<HTMLButtonElement | null>(null);
defineExpose({ focusOpen: () => openButton.value?.focus() });
const heights = [3, 7, 4, 12, 19, 9, 26, 39, 18, 12, 24, 10, 5];
const steps = [
  {
    icon: FileAudio,
    title: 'workspace.openFile',
    description: 'workspace.stepOpen',
  },
  {
    icon: AudioLines,
    title: 'workspace.stepTranscribeTitle',
    description: 'workspace.stepTranscribe',
  },
  {
    icon: FileText,
    title: 'workspace.stepSummaryTitle',
    description: 'workspace.stepSummary',
  },
] as const;
</script>

<style scoped>
.welcome { display: flex; padding: 30px var(--reader-gutter); container-type: inline-size; }
.welcome-body { margin: auto; width: min(100%, 720px); }
.welcome-mark, .wave, .welcome-open, strong { display: flex; align-items: center; justify-content: center; }
.welcome-mark { gap: 14px; margin-bottom: 22px; }
.file { display: grid; place-items: center; width: 60px; height: 60px; border-radius: 19px;
  background: rgb(var(--velo-fg) / .045); border: 1px solid rgb(var(--velo-fg) / .09); }
.wave { gap: clamp(4px, 1cqw, 8px); mask-image: linear-gradient(to right, transparent, black 60%); }
.wave:last-child { transform: scaleX(-1); }
.wave i { width: 2px; border-radius: 3px; background: rgb(var(--velo-fg) / .34); }
h1 { font-size: clamp(24px, 5cqw, 32px); font-weight: 640; line-height: 1.4; letter-spacing: -.5px; text-wrap: balance; }
.intro { max-width: 500px; margin: 10px auto 24px; font-size: 15px; line-height: 1.7; color: rgb(var(--velo-fg)/.68); text-wrap: balance; }
.welcome-open { gap: 9px; margin: auto; min-height: 42px; padding: 10px 20px; }
.hint, .manual, li p { font-size: 13px; line-height: 1.65; color: rgb(var(--velo-fg)/.62); }
.hint { margin-top: 13px; }
.hint span { display: inline-block; margin-inline: 5px; font-size: 12px; }
.welcome-steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px;
  margin-top: clamp(22px, 4.5vh, 38px); padding: 20px 16px;
  background: rgb(var(--velo-fg)/.035); border: 1px solid rgb(var(--velo-fg)/.08); border-radius: 18px; }
strong { gap: 8px; font-weight: 550; font-size: 14px; margin-bottom: 6px; }
li p { text-wrap: balance; }
.manual { margin-top: 14px; font-size: 12px; }
@container (max-width: 500px) {
  .welcome-steps { grid-template-columns: 1fr; gap: 14px; text-align: left; }
  strong { justify-content: flex-start; margin-bottom: 2px; }
  li p { margin-left: 25px; }
}
@media (max-height: 550px) {
  .welcome-mark { display: none; }
  .welcome { padding-block: 18px; }
  .welcome-steps { margin-top: 18px; padding-block: 12px; }
}
</style>
