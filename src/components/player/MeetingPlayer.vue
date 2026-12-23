<template>
  <div ref="root" class="deck" :class="{ mini: workspace.miniPlayer }" @keydown.esc="closeMenu" @focusout="leave">
    <div class="transport flex items-center gap-3">
      <button
        class="play"
        :aria-label="t(playing ? 'controls.pause' : 'controls.play')"
        @click="player.togglePlay"
      >
        <component :is="playing ? Pause : Play" class="size-[18px] fill-current" />
      </button>
      <div
        ref="lane"
        class="lane"
        :style="{ '--at': progress + '%' }"
        @pointermove="hover"
        @pointerleave="hint = null"
      >
        <div
          v-for="layer in 2"
          :key="layer"
          class="wave"
          :class="{ played: layer === 2 }"
          aria-hidden="true"
        >
          <i v-for="(level, i) in bins" :key="i" :style="{ height: 4 + 29 * level + 'px' }" />
        </div>
        <span v-if="hint !== null" class="hint" :style="{ left: hint * 100 + '%' }">{{
          formatTime(hint * duration)
        }}</span>
        <input
          type="range"
          min="0"
          :max="duration"
          step="0.1"
          :disabled="!duration"
          :value="time"
          :aria-label="t('reader.position')"
          :aria-valuetext="formatTime(time)"
          :title="t('reader.activity')"
          @keydown.stop
          @input="drag = Number(($event.target as HTMLInputElement).value)"
          @change="seek(Number(($event.target as HTMLInputElement).value))"
          @pointercancel="drag = null"
          @blur="drag = null"
        />
      </div>
      <div class="clock tabular-nums">
        <strong>{{ formatTime(time) }}</strong
        ><span> / </span>{{ formatTime(duration) }}
      </div>
      <select
        data-testid="reader-speed"
        :aria-label="t('reader.speed')"
        :title="t('reader.speed')"
        :value="player.speed"
        @keydown.stop
        @change="player.setSpeed(Number(($event.target as HTMLSelectElement).value))"
      >
        <option v-for="speed in speeds" :key="speed" :value="speed">{{ speed }}×</option>
      </select>
      <button
        ref="trigger"
        data-testid="reader-menu"
        class="icon"
        :aria-expanded="menu"
        :aria-label="t('reader.menu')"
        @click="toggle"
      >
        <component :is="player.muted ? VolumeX : Ellipsis" class="size-5" />
      </button>
    </div>
    <div v-if="!workspace.miniPlayer" class="actions">
      <button
        v-for="delta in [-10, 10]"
        :key="delta"
        class="icon relative"
        :data-testid="delta > 0 ? 'reader-forward' : 'reader-back'"
        :disabled="!duration"
        :aria-label="t(delta < 0 ? 'toast.seekBackward' : 'toast.seekForward', { seconds: 10 })"
        :title="t(delta < 0 ? 'toast.seekBackward' : 'toast.seekForward', { seconds: 10 })"
        @click="player.seek(delta, true)"
      >
        <component :is="delta < 0 ? RotateCcw : RotateCw" class="size-[22px]" :stroke-width="1.5" />
        <b class="absolute text-[9px]">10</b>
      </button>
      <label v-if="moments.length" class="topic">
        <span class="truncate">{{ active?.title || t('reader.opening') }}</span
        ><ChevronDown class="size-4 shrink-0" />
        <select
          :aria-label="t('reader.moments')"
          :title="active?.title || t('reader.opening')"
          :value="active?.sources[0].start ?? ''"
          @keydown.stop
          @change="seek(Number(($event.target as HTMLSelectElement).value))"
        >
          <option value="">{{ t('reader.opening') }}</option>
          <option v-for="m in chapters" :key="m.sources[0].start" :value="m.sources[0].start">
            {{ formatTime(m.sources[0].start) }} · {{ m.title.slice(0, 90) }}
          </option>
        </select>
      </label>
      <button
        v-if="excerpt"
        class="ask"
        :aria-label="t('reader.ask')"
        @click="
          emit('ask', excerpt);
          menu = false;
        "
      >
        <MessageCirclePlus class="size-4" /><span>{{ t('reader.ask') }}</span>
      </button>
    </div>
    <div v-if="menu" class="deck-menu" :class="{ up: workspace.playerBelow }">
      <div class="flex items-center gap-2">
        <button
          class="icon"
          :aria-label="t(player.muted ? 'controls.unmute' : 'controls.mute')"
          @click="player.toggleMute"
        >
          <component :is="player.muted ? VolumeX : Volume2" class="size-4" />
        </button>
        <input
          type="range"
          min="0"
          max="100"
          :aria-label="t('workspace.volume')"
          :value="player.volume"
          @input="player.setVolume(Number(($event.target as HTMLInputElement).value))"
        />
      </div>
      <template v-if="workspace.miniPlayer">
        <button @click="player.seek(-10, true)">
          <RotateCcw />{{ t('toast.seekBackward', { seconds: 10 }) }}
        </button>
        <button @click="player.seek(10, true)">
          <RotateCw />{{ t('toast.seekForward', { seconds: 10 }) }}
        </button>
        <button
          v-if="excerpt"
          @click="
            emit('ask', excerpt);
            menu = false;
          "
        >
          <MessageCirclePlus />{{ t('reader.ask') }}
        </button>
      </template>
      <button
        data-testid="reader-mini"
        @click="
          workspace.miniPlayer = !workspace.miniPlayer;
          menu = false;
        "
      >
        <Minimize2 />{{ t(workspace.miniPlayer ? 'reader.expand' : 'reader.mini') }}
      </button>
      <button
        data-testid="reader-move"
        @click="
          workspace.playerBelow = !workspace.playerBelow;
          menu = false;
        "
      >
        <PanelBottom />{{ t(workspace.playerBelow ? 'reader.above' : 'reader.below') }}
      </button>
      <button
        @click="
          menu = false;
          emit('close');
        "
      >
        <X />{{ t('workspace.closePlayer') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onScopeDispose, watch } from 'vue';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  MessageCirclePlus,
  ChevronDown,
  Ellipsis,
  Minimize2,
  PanelBottom,
  X,
} from '@lucide/vue';
import { usePlayerStore } from '@/stores/playerStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { useI18n } from '@/composables/useI18n';
import { formatTime } from '@/utils/formatters';
import { activityBins, timelineChapters, type Moment } from '@/utils/meetingReader';
import type { TranscriptSegment } from '@/types/transcript';

const props = defineProps<{ moments: Moment[]; segments: TranscriptSegment[] }>();
const emit = defineEmits<{ ask: [segment: TranscriptSegment]; close: [] }>();
const player = usePlayerStore();
const workspace = useWorkspaceStore();
const { t } = useI18n();
const root = ref<HTMLElement>();
const lane = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const menu = ref(false);
const drag = ref<number | null>(null);
const hint = ref<number | null>(null);
const count = ref(96);
const speeds = computed(() =>
  [...new Set([0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, player.speed])].sort((a, b) => a - b),
);
const playing = computed(() => player.state === 'playing');
const duration = computed(() => player.duration || player.mediaInfo?.duration || 0);
const time = computed(() => drag.value ?? player.currentTime);
const progress = computed(() =>
  duration.value ? Math.min(100, Math.max(0, (100 * time.value) / duration.value)) : 0,
);
const bins = computed(() => activityBins(props.segments, duration.value, count.value, 'density'));
const chapters = computed(() => timelineChapters(props.moments));
const active = computed(() => {
  for (let i = chapters.value.length - 1; i >= 0; i--)
    if (chapters.value[i].sources[0].start <= time.value) return chapters.value[i];
  return undefined;
});
const excerpt = computed(() => {
  // A silence between two turns belongs to neither speaker. Quote the
  // preceding segment with its real time, or the first one before speech.
  let low = 0,
    high = props.segments.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (props.segments[mid].start <= time.value) low = mid + 1;
    else high = mid;
  }
  return props.segments[Math.max(0, low - 1)];
});
function seek(value: number) {
  drag.value = null;
  if (duration.value) player.seekAbsolute(Math.max(0, Math.min(duration.value, value)));
}
function hover(e: PointerEvent) {
  const rect = lane.value?.getBoundingClientRect();
  if (rect?.width) hint.value = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
}
function closeMenu(e: KeyboardEvent) {
  if (!menu.value) return;
  e.stopPropagation();
  menu.value = false;
  trigger.value?.focus();
}
function toggle() {
  menu.value = !menu.value;
  trigger.value?.focus();
}
function leave(e: FocusEvent) {
  if (e.relatedTarget && !root.value?.contains(e.relatedTarget as Node)) menu.value = false;
}
function outside(e: PointerEvent) {
  if (!root.value?.contains(e.target as Node)) menu.value = false;
}
watch(
  () => [player.mediaInfo?.path, workspace.playerOpen],
  () => {
    menu.value = false;
    drag.value = null;
  },
);
let observer: ResizeObserver | undefined;
onMounted(() => {
  if (typeof ResizeObserver !== 'undefined' && lane.value) {
    observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width)
        count.value = Math.max(10, Math.floor(entry.contentRect.width / 4.6));
    });
    observer.observe(lane.value);
  }
  window.addEventListener('pointerdown', outside);
});
onScopeDispose(() => {
  observer?.disconnect();
  window.removeEventListener('pointerdown', outside);
});
</script>

<style scoped>
.deck {
  position: relative;
  container-type: inline-size;
  border-radius: 23px;
  padding: 12px 12px 7px;
  background: rgb(var(--velo-fg) / 0.045);
  font-size: 13px;
}
button,
.topic {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 10px;
  font-weight: 500;
}
button:hover,
.topic:hover {
  background: rgb(var(--velo-fg) / 0.08);
}
.play,
.play:hover {
  background: rgb(var(--velo-fg));
  color: rgb(var(--velo-surface));
  width: 44px;
  height: 44px;
  border-radius: 100%;
  flex: none;
}
.icon {
  width: 32px;
  height: 32px;
  flex: none;
}
.clock {
  font-size: 12px;
  color: rgb(var(--velo-fg) / 0.62);
  white-space: nowrap;
}
.clock strong {
  color: rgb(var(--velo-fg));
}
select {
  appearance: none;
  cursor: pointer;
  border: 1px solid rgb(var(--velo-fg) / 0.1);
  border-radius: 16px;
  padding: 4px 9px;
  background: rgb(var(--velo-surface));
  color: rgb(var(--velo-fg));
  font-size: 12px;
  text-align: center;
}
.lane {
  position: relative;
  flex: 1;
  min-width: 40px;
  height: 42px;
}
.wave {
  display: flex;
  align-items: center;
  justify-content: space-between;
  position: absolute;
  inset: 0;
  opacity: 0.22;
}
.wave i {
  border-radius: 4px;
  width: 2.6px;
  background: currentColor;
}
.played {
  opacity: 1;
  clip-path: inset(0 calc(100% - var(--at)) 0 0);
}
.lane:after {
  content: '';
  position: absolute;
  left: var(--at);
  top: 2px;
  height: 36px;
  width: 2px;
  background: currentColor;
  pointer-events: none;
}
.lane input,
.topic select {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.lane input {
  cursor: ew-resize;
}
.lane:focus-within,
.topic:focus-within {
  outline: 2px solid rgb(var(--velo-accent));
  border-radius: 6px;
}
.hint {
  position: absolute;
  bottom: 100%;
  transform: translateX(-50%);
  background: rgb(var(--velo-fg));
  color: rgb(var(--velo-surface));
  border-radius: 8px;
  padding: 2px 7px;
  pointer-events: none;
}
.actions {
  display: flex;
  align-items: center;
  gap: 3px;
  margin-top: 5px;
}
.topic {
  position: relative;
  min-width: 0;
  margin-left: 0;
  padding: 5px 8px;
  color: rgb(var(--velo-fg) / 0.8);
}
.ask {
  margin-left: auto;
  color: rgb(var(--velo-accent));
  padding: 5px 8px;
  white-space: nowrap;
  flex: none;
}
.deck-menu {
  position: absolute;
  max-height: min(320px, 45vh);
  overflow-y: auto;
  z-index: 5;
  top: 55px;
  right: 6px;
  width: max-content;
  padding: 7px;
  border-radius: 16px;
  background: rgb(var(--velo-surface));
  border: 1px solid rgb(var(--velo-fg) / 0.12);
  box-shadow: 0 6px 25px #0002;
}
.deck-menu.up {
  bottom: 100%;
  top: auto;
  max-height: min(300px, 38vh);
}
@media (max-height: 510px) {
  .deck {
    padding: 5px 9px;
  }
  .play {
    width: 33px;
    height: 33px;
  }
  .actions {
    margin-top: 0;
  }
  .deck-menu.up {
    max-height: 35vh;
  }
}
.deck-menu > button {
  justify-content: start;
  padding: 8px 12px;
  width: 100%;
  gap: 10px;
}
.deck-menu svg {
  width: 16px;
  height: 16px;
}
.transport > .icon { margin-left: -8px; }
.actions:before { content: ''; order: 1; flex: none; margin-inline: 5px; width: 1px; height: 16px; background: rgb(var(--velo-fg)/.16); }
.topic { order: 2; }
.ask { order: 3; font-size: 12.5px; }
.deck.mini { border-radius: 40px; padding-block: 9px; }
.mini .play { width: 38px; height: 38px; }
.transport > select { padding: 0 8px; min-height: 29px; min-width: 41px; font-weight: 550; }
@container (max-width:520px) {
  .transport { gap: 8px; }
  .clock {
    display: grid;
    text-align: center;
    font-size: 11px;
  }
  .clock span,
  .ask span {
    display: none;
  }
  .play {
    height: 34px;
    width: 34px;
  }
  select {
    padding: 4px;
  }
}
</style>
