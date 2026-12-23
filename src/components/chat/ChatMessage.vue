<template>
  <article
    class="flex min-w-0"
    :class="user ? 'justify-end' : 'justify-start'"
    :aria-label="t(user ? 'chat.you' : 'chat.assistant')"
  >
    <div
      v-if="user"
      class="flex min-w-0 max-w-[90%] sm:max-w-[82%] flex-col items-end gap-2"
    >
      <div class="chat-user-bubble">
        <p
          class="reading-text whitespace-pre-wrap break-words text-fg/90 [overflow-wrap:anywhere]"
        >
          {{ message.text }}
        </p>
      </div>
    </div>
    <div v-else class="w-full min-w-0 space-y-2">
      <header class="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <span
          class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent/10 text-accent"
          ><AudioLines class="w-[18px] h-[18px]" aria-hidden="true"
        /></span>
        <p class="text-sm font-medium text-fg/70">
          {{ t("chat.assistant") }}
        </p>
        <span
          v-if="message.status === 'streaming'"
          role="status"
          class="flex items-center gap-1.5 rounded-full bg-accent/[0.08] px-2.5 py-1 text-xs text-accent"
        >
          <LoaderCircle
            class="w-3 h-3 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />{{ t("chat.answering") }}
        </span>
      </header>
      <div class="min-w-0 space-y-3">
        <div class="chat-answer reading-text">
          <template v-for="(node, index) in nodes" :key="index">
            <hr v-if="node.type === 'divider'" />
            <div
              v-else-if="node.type === 'table'"
              class="answer-table overflow-x-auto"
            >
              <table class="w-full text-left">
                <thead>
                  <tr>
                    <th
                      v-for="(title, col) in node.headers"
                      :key="col"
                      scope="col"
                      :class="columnClass(title)"
                    >
                      {{ title.replace(/\*\*/g, "") }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, rowId) in node.rows" :key="rowId">
                    <td v-for="(parts, col) in row" :key="col">
                      <ChatInline :parts="parts" @seek="seek" />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <pre
              v-else-if="node.type === 'code'"
              class="rounded-xl border border-fg/10 bg-fg/[0.035] p-4 overflow-x-auto whitespace-pre-wrap break-words text-sm leading-relaxed"
            ><code>{{ node.text }}</code></pre>
            <component
              :is="`h${Math.min(6, Math.max(3, node.level + 1))}`"
              v-else-if="node.type === 'heading'"
              class="chat-answer-heading font-semibold tracking-tight text-fg/95"
              :class="
                node.level <= 2 ? 'text-lg leading-7' : 'text-base leading-7'
              "
            >
              <ChatInline :parts="node.parts" @seek="seek" />
            </component>
            <component
              :is="node.start === undefined ? 'ul' : 'ol'"
              v-else-if="node.type === 'list'"
              :start="node.start"
              :class="node.start === undefined ? 'list-disc' : 'list-decimal'"
            >
              <li v-for="(parts, item) in node.items" :key="item">
                <ChatInline :parts="parts" @seek="seek" />
              </li>
            </component>
            <p v-else class="whitespace-pre-wrap">
              <ChatInline :parts="node.parts" @seek="seek" />
            </p>
          </template>
          <span
            v-if="message.status === 'streaming' && !message.text"
            class="flex gap-1.5 py-2"
            aria-hidden="true"
          >
            <span
              v-for="dot in 3"
              :key="dot"
              class="w-1.5 h-1.5 rounded-full bg-accent/50"
            />
          </span>
        </div>
        <div
          v-if="
            message.coverage ||
            draft ||
            message.status === 'failed' ||
            message.status === 'cancelled'
          "
          class="flex flex-wrap items-center gap-x-3 gap-y-2 px-1 text-xs leading-relaxed text-fg/60"
        >
          <p
            v-if="message.status === 'failed' || message.status === 'cancelled'"
            class="basis-full"
          >
            {{
              t(
                message.status === "failed"
                  ? "chat.partialFailed"
                  : "chat.partialCancelled",
              )
            }}
          </p>
          <p v-if="message.coverage" class="flex-1 min-w-0">
            {{
              t(
                message.coverage.transcript === "full"
                  ? "chat.full"
                  : "chat.excerpts",
              )
            }}
            · {{ t(`chat.summary.${message.coverage.summary}`)
            }}<template v-if="omitted">
              · {{ t("chat.omitted", { count: omitted }) }}</template
            >
          </p>
          <button
            v-if="draft"
            type="button"
            data-testid="use-chat-prompt"
            class="text-xs text-accent rounded-lg border border-accent/20 px-3 py-2 hover:bg-accent/10 focus-visible:outline focus-visible:outline-accent"
            @click="emit('prompt', draft)"
          >
            {{ t("chat.usePrompt") }}
          </button>
        </div>
      </div>
    </div>
  </article>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { AudioLines, LoaderCircle } from "@lucide/vue";
import type { ChatMessage as Message } from "@/types/chat";
import { parseChatText, promptDraft } from "@/utils/chatContent";
import { usePlayerStore } from "@/stores/playerStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useI18n } from "@/composables/useI18n";
import ChatInline from "./ChatInline.vue";
const props = defineProps<{ message: Message }>();
const emit = defineEmits<{ (event: "prompt", text: string): void }>();
const { t } = useI18n();
const player = usePlayerStore();
const settings = useSettingsStore();
const user = computed(() => props.message.role === "user");
const nodes = computed(() =>
  parseChatText(
    props.message.text,
    props.message.sources ?? [],
    settings.settings.general.show_summary_timestamps,
  ),
);
const draft = computed(() =>
  props.message.status === "complete" ? promptDraft(props.message.text) : null,
);
const omitted = computed(
  () =>
    (props.message.coverage?.omitted_pairs ?? 0) +
    (props.message.clientOmittedPairs ?? 0),
);
function columnClass(title: string) {
  const label = title.replace(/\*\*/g, "").trim();
  if (/^(#|ลำดับ|no\.?)$/i.test(label)) return "number-column";
  if (/ผู้รับผิดชอบ|^(owner|assignee|responsible)\b/i.test(label))
    return "owner-column";
  if (
    /กำหนดส่ง|กำหนดเวลา|ระยะเวลา|ครบกำหนด|^(due|deadline|timeframe)\b/i.test(
      label,
    )
  )
    return "due-column";
}
function seek(seconds: number) {
  player.seekAbsolute(seconds);
}
</script>
<style scoped>
.chat-user-bubble {
  text-wrap: pretty;
  min-width: 0;
  border-radius: 22px;
  background: rgb(var(--velo-fg) / 0.07);
  padding: 11px 18px;
}
.chat-answer {
  overflow-wrap: anywhere;
  font-size: 16px;
  line-height: 1.8;
  color: rgb(var(--velo-fg) / 0.91);
}
.chat-answer > * + * {
  margin-top: 0.75em;
}
.chat-answer > .chat-answer-heading {
  line-height: 1.55;
  letter-spacing: normal;
  color: rgb(var(--velo-fg));
  text-wrap: pretty;
}
.chat-answer > h3 {
  font-size: 1.25em;
}
.chat-answer > h4 {
  font-size: 1.08em;
}
.chat-answer > * + .chat-answer-heading {
  margin-top: 1.35em;
}
.chat-answer > .chat-answer-heading + * {
  margin-top: 0.4em;
}
.chat-answer > hr {
  border-color: rgb(var(--velo-fg) / 0.12);
  margin-block: 1.1em;
}
.chat-answer > hr + * {
  margin-top: 0;
}
.chat-answer :is(ol, ul) {
  padding-inline-start: 1.4em;
}
.chat-answer li {
  padding-inline-start: 0.2em;
}
.chat-answer li + li {
  margin-top: 0.35em;
}
.chat-answer li::marker {
  color: rgb(var(--velo-fg) / 0.62);
}
.chat-answer ul li::marker {
  font-size: 0.8em;
}
.answer-table {
  font-size: 0.93em;
  line-height: 1.65;
  border-radius: 12px;
  border: 1px solid rgb(var(--velo-fg) / 0.11);
}
.answer-table th {
  background: rgb(var(--velo-fg) / 0.05);
  font-weight: 600;
  white-space: nowrap;
}
.answer-table :is(th, td) {
  padding: 13px 16px;
  vertical-align: top;
}
.answer-table td {
  border-top: 1px solid rgb(var(--velo-fg) / 0.1);
  overflow-wrap: anywhere;
}
.answer-table td:not(:first-child) {
  min-width: 8em;
}
.answer-table .number-column {
  width: 3em;
}
.answer-table .owner-column {
  width: 24%;
  min-width: 12em;
}
.answer-table .due-column {
  width: 23%;
  min-width: 12em;
}
.answer-table table:has(.owner-column):has(.due-column) {
  min-width: 46em;
}
.answer-table table:has(.number-column:first-child) :first-child:is(th, td) {
  text-align: center;
  color: rgb(var(--velo-fg) / 0.65);
}
</style>
