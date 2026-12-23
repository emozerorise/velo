<template>
  <section v-if="moments.length" class="mt-6">
    <button
      class="w-full flex items-center justify-between text-[17px] font-semibold min-h-8 mb-[5px]"
      :aria-expanded="open"
      @click="open = !open"
    >
      {{ t('reader.timeline') }}
      <span class="flex items-center gap-1 px-1.5 text-[12.5px] font-normal text-fg/60">
        {{ open ? t('reader.fold') : t('reader.unfold', { count: chapters.length }) }}
        <ChevronDown class="size-4" :class="{ 'rotate-180': open }" />
      </span>
    </button>
    <ol v-show="open">
      <li
        v-for="(chapter, index) in chapters"
        :key="chapter.sources[0].start"
        class="flex items-start gap-[17px]"
        :class="{
          current:
            player.currentTime >= chapter.sources[0].start &&
            player.currentTime < (chapters[index + 1]?.sources[0].start ?? Infinity),
        }"
      >
        <button
          class="time"
          :aria-label="t('summary.jump', { time: formatTime(chapter.sources[0].start) })"
          @click="emit('seek', chapter.sources[0].start)"
        >
          <Play class="size-2.5 fill-current" />{{ formatTime(chapter.sources[0].start) }}
        </button>
        <div class="point flex-1 min-w-0">
          <button
            class="flex items-center justify-between gap-2 text-left w-full min-h-[37px] py-[3px] text-[14.5px]"
            :aria-expanded="selected === index"
            @click="selected = selected === index ? -1 : index"
          >
            <span class="line-clamp-2">{{ chapter.title }}</span>
            <ChevronDown class="size-4 shrink-0" :class="{ 'rotate-180': selected === index }" />
          </button>
          <div v-if="selected === index" class="pb-3">
            <div v-for="(item, i) in chapter.sources" :key="item.start" class="mb-2 text-sm">
              <p
                v-if="i === 0 || chapter.sources[i - 1].title !== item.title"
                class="select-text leading-relaxed mb-2"
              >{{ item.title }}</p>
              <p class="text-fg/70 select-text leading-relaxed">“{{ item.text }}”</p>
              <div class="flex flex-wrap items-center gap-3 mt-1 text-accent text-[13px]">
                <button
                  v-if="chapter.sources.length > 1"
                  class="inline-flex gap-1 items-center"
                  :aria-label="t('summary.jump', { time: formatTime(item.start) })"
                  @click="emit('seek', item.start)"
                >
                  <Play class="size-3" />{{ formatTime(item.start) }}
                </button>
                <button @click="emit('ask', item)">
                  {{ t('reader.ask') }}
                </button>
                <button @click="emit('transcript', item.start)">
                  {{ t('reader.follow') }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </li>
    </ol>
  </section>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronDown, Play } from '@lucide/vue';
import { useI18n } from '@/composables/useI18n';
import { usePlayerStore } from '@/stores/playerStore';
import { formatTime } from '@/utils/formatters';
import { timelineChapters, type Moment } from '@/utils/meetingReader';
const props = defineProps<{ moments: Moment[] }>();
const chapters = computed(() => timelineChapters(props.moments));
const emit = defineEmits<{
  ask: [item: Moment];
  seek: [seconds: number];
  transcript: [seconds: number];
}>();
const { t } = useI18n();
const player = usePlayerStore();
const open = ref(true);
const selected = ref(-1);
</script>
<style scoped>
.time {
  display: flex;
  align-items: center;
  gap: 5px;
  justify-content: center;
  min-width: 67px;
  font-weight: 520;
  height: 22px;
  margin-top: 9px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: rgb(var(--velo-fg) / 0.65);
  border-radius: 8px;
}
.current .time,
.time:hover {
  background: rgb(var(--velo-accent) / 0.09);
  color: rgb(var(--velo-accent));
}
.point {
  position: relative;
  padding-inline-start: 21px;
  overflow-wrap: anywhere;
}
.point:before {
  position: absolute;
  content: '';
  top: 0;
  bottom: 0;
  left: 0;
  width: 1px;
  background: rgb(var(--velo-fg) / 0.16);
}
li:first-child .point:before {
  top: 19px;
}
li:last-child .point:before {
  bottom: calc(100% - 20px);
}
.point:after {
  position: absolute;
  content: '';
  width: 7px;
  height: 7px;
  top: 15px;
  left: -3px;
  border-radius: 100%;
  background: rgb(var(--velo-fg) / 0.51);
  box-shadow: 0 0 0 4px rgb(var(--velo-surface));
}
.current .point:after {
  background: rgb(var(--velo-accent));
  box-shadow: 0 0 0 4px rgb(var(--velo-accent) / 0.1);
}
.current .point > button,
.point > button:hover {
  color: rgb(var(--velo-accent));
}
</style>
