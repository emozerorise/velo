<template>
  <div class="summary-body reading-text space-y-4 text-fg/80 select-text">
    <template v-for="(node, index) in nodes" :key="index">
      <div
        v-if="points && (node.type === 'paragraph' || node.type === 'bullet') && (node.speaker || (showTimestamps && node.parts.some(p => p.type === 'stamp')))"
        class="reading-point"
      >
        <div class="point-header">
          <span v-if="node.speaker" class="point-speaker">
            <SpeakerText :text="node.speaker" />
          </span>
          <SummaryLine
            v-if="showTimestamps" :parts="node.parts.filter(p => p.type === 'stamp')"
            show-timestamps citations-only @seek="emit('seek', $event)"
          />
        </div>
        <SummaryLine :parts="node.parts" @seek="emit('seek', $event)" />
      </div>
      <p
        v-else-if="article && (node.type === 'paragraph' || (node.type === 'bullet' && !node.depth))"
        class="work-row"
      >
        <SummaryLine
          :parts="node.parts"
          :show-timestamps="showTimestamps"
          @seek="emit('seek', $event)"
        />
      </p>
      <div v-else-if="article && node.type === 'table' && isTaskTable(node.headers)" class="tasks">
        <div v-for="(row, i) in node.rows" :key="i" class="assignment">
          <span class="owner">
            <b aria-hidden="true">{{ prose(row[0]).slice(0, 1) }}</b>
            <SummaryLine
              :parts="row[0]"
              :show-timestamps="showTimestamps"
              @seek="emit('seek', $event)"
            />
          </span>
          <span class="job">
            <SummaryLine
              :parts="row[1]"
              :show-timestamps="showTimestamps"
              @seek="emit('seek', $event)"
            />
          </span>
          <span class="due">
            <CalendarDays class="size-3.5 shrink-0" aria-hidden="true" />
            <SummaryLine
              :parts="row[2]"
              :show-timestamps="showTimestamps"
              @seek="emit('seek', $event)"
            />
          </span>
        </div>
      </div>
      <div
        v-else
        class="flex gap-2.5 min-w-0"
        :style="node.type === 'bullet' ? { paddingLeft: `${node.depth * 0.9}rem` } : undefined"
      >
        <span
          v-if="node.type === 'bullet'"
          class="summary-bullet mt-[0.8em] h-1 w-1 rounded-full bg-fg/30 shrink-0"
          aria-hidden="true"
        />
        <div class="min-w-0 flex-1">
          <component
            :is="`h${Math.min(3 + node.depth, 6)}`"
            v-if="node.type === 'subheading'"
            class="font-semibold text-fg/90"
            ><SpeakerText :text="node.text" /></component
          >
          <div
            v-else-if="node.type === 'table'"
            class="overflow-x-auto rounded-lg border border-fg/15"
          >
            <table class="w-full border-collapse text-left">
              <thead class="bg-fg/5 text-fg/90">
                <tr>
                  <th
                    v-for="(header, col) in node.headers"
                    :key="col"
                    :class="{ 'task-column': col === taskColumn(node.headers) }"
                    scope="col"
                    class="px-3 py-2 font-semibold"
                  >
                    <SpeakerText :text="header.replace(/\*\*/g, '')" />
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(row, rowIndex) in node.rows"
                  :key="rowIndex"
                  class="border-t border-fg/10"
                >
                  <td v-for="(cell, col) in row" :key="col" class="min-w-28 px-3 py-2 align-top">
                    <SummaryLine
                      :parts="cell"
                      :show-timestamps="showTimestamps"
                      @seek="emit('seek', $event)"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <SummaryLine
            v-else
            :parts="node.parts"
            :show-timestamps="showTimestamps"
            @seek="emit('seek', $event)"
          />
        </div>
      </div>
    </template>
    <p v-if="!nodes.length" class="text-sm text-fg/40">
      {{ t('summary.notSpecified') }}
    </p>
  </div>
</template>

<script setup lang="ts">
import SpeakerText from './SpeakerText.vue';
import { CalendarDays } from '@lucide/vue';
import { taskColumn } from '@/utils/summaryReading';
import { prose } from '@/utils/meetingReader';
import SummaryLine from './SummaryLine.vue';
import type { SummarySection } from '@/utils/summaryMarkdown';
import { useI18n } from '@/composables/useI18n';

withDefaults(
  defineProps<{
    nodes: SummarySection['nodes'];
    showTimestamps?: boolean;
    article?: boolean;
    points?: boolean;
  }>(),
  {
    showTimestamps: false,
  },
);
const emit = defineEmits<{
  (e: 'seek', seconds: number): void;
}>();
const { t } = useI18n();
function isTaskTable(headers: string[]) {
  return (
    headers.length === 3 &&
    /^(owner|ผู้รับผิดชอบ)$/i.test(headers[0]) &&
    /^(task|งาน)$/i.test(headers[1]) &&
    /^(due|due date|กำหนดส่ง)$/i.test(headers[2])
  );
}
</script>
<style scoped>
.summary-body > .reading-point {
  margin-block: 16px;
  padding-inline-start: 14px;
  border-inline-start: 2px solid rgb(var(--velo-fg) / .12);
}
.point-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 3px;
  font-size: 14px;
}
.point-speaker :deep(.speaker-mention) {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  background: transparent;
}
.point-speaker :deep(.speaker-mention)::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
}
.point-header :deep(.select-none) { margin-top: 0; }
.point-header :deep(button) { cursor: pointer; }

.tasks {
  container-type: inline-size;
}
.assignment {
  display: grid;
  grid-template-columns: 82px minmax(0, 1fr) fit-content(25%);
  align-items: center;
  min-height: 44px;
  gap: 10px;
  font-size: 14px;
  padding: 8px 0;
  border-top: 1px solid rgb(var(--velo-fg) / 0.1);
}
.owner,
.due {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}
.due {
  color: rgb(var(--velo-fg) / 0.65);
  font-size: 13px;
}
.owner b {
  display: grid;
  place-items: center;
  flex: none;
  width: 25px;
  height: 25px;
  border-radius: 50%;
  background: light-dark(#e4ebff, #313c5c);
  color: light-dark(#314a91, #b8cafe);
  font-size: 12px;
  font-weight: 520;
}
.assignment:nth-child(even) .owner b {
  background: light-dark(#ffefd9, #4b3926);
  color: light-dark(#894a0b, #ffcf94);
}
@container (max-width:480px) {
  .assignment {
    grid-template-columns: 1fr auto;
    gap: 4px;
  }
  .job {
    grid-row: 2;
    grid-column: 1/-1;
  }
}
</style>
