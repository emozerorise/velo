<template>
  <BaseModal
    :is-open="true"
    :title="t('speakers.manage')"
    wide
    @close="close()"
  >
    <div class="space-y-4 text-sm">
      <div
        v-if="busy"
        class="flex gap-3 items-center py-8 justify-center"
        role="status"
      >
        <AudioLines class="size-6 text-accent animate-pulse" />
        {{ t("speakers.working") }}
      </div>
      <template v-else>
        <div v-if="review" class="rounded-xl bg-fg/5 px-4 py-3 space-y-1">
          <strong>{{
            review.ai ? "pyannote · CAM++" : t("speakers.basic")
          }}</strong>
          <p class="text-xs leading-relaxed text-fg/75">
            {{ t(review.ai ? "speakers.explain" : "speakers.offline") }}
          </p>
        </div>
        <div v-if="speakers && !draftId" class="space-y-1">
          <button
            type="button"
            class="text-accent"
            data-testid="speaker-upgrade"
            :disabled="saving || !!pending"
            @click="detect(true)"
          >
            {{ t("speakers.upgrade") }}
          </button>
          <p class="text-xs text-fg/70">{{ t("speakers.upgradeHint") }}</p>
        </div>
        <section
          v-if="target"
          class="rounded-xl bg-accent/5 px-4 py-3 space-y-3 leading-relaxed"
        >
          <div class="flex items-center justify-between gap-3">
            <strong>{{ t("speakers.aiNames") }}</strong>
            <span class="truncate text-xs text-fg/70">{{ target.model }}</span>
          </div>
          <p v-if="pending" role="status" class="flex justify-between gap-2">
            {{ t("speakers.looking") }}
            <button class="text-accent" @click="cancelNames">
              {{ t("summary.cancel") }}
            </button>
          </p>
          <template v-else-if="!results">
            <p v-if="nameFailed" role="alert">{{ t("speakers.nameFailed") }}</p>
            <p v-if="external" class="text-xs text-fg/75">
              {{
                t("speakers.sendText", {
                  host: providerHost(target.base_url),
                  provider: target.provider,
                })
              }}
            </p>
            <button
              class="text-accent"
              data-testid="suggest-names"
              @click="analyse()"
            >
              {{ t("speakers.analyse") }}
            </button>
          </template>
          <template v-else>
            <p v-if="!results.length" role="status">
              {{ t("speakers.noEvidence") }}
            </p>
            <div
              v-for="item in results"
              :key="item.group"
              class="border-t border-fg/10 pt-3 space-y-1"
            >
              <div class="flex flex-wrap justify-between gap-2">
                <strong>{{ label(item.group) }} · {{ item.name }}</strong>
                <button
                  class="text-accent"
                  :data-testid="'accept-name-' + item.group"
                  :disabled="saving || names[item.group] === item.name"
                  @click="names[item.group] = item.name"
                >
                  {{
                    t(
                      names[item.group] === item.name
                        ? "speakers.selected"
                        : "speakers.useName",
                    )
                  }}
                </button>
              </div>
              <p class="text-xs text-fg/70">
                {{ t(item.introduction ? "speakers.intro" : "speakers.reply") }}
              </p>
              <div v-for="j in item.evidence.slice(0, 3)" :key="j">
                <button
                  v-for="k in item.introduction ? [j] : [j, j + 1]"
                  :key="k"
                  class="flex gap-2 text-left text-fg/85 py-1 w-full"
                  @click="preview(k)"
                >
                  <span class="text-accent tabular-nums">{{
                    formatTime(segments[k].start)
                  }}</span>
                  <span class="line-clamp-2">{{ segments[k].text }}</span>
                </button>
              </div>
            </div>
          </template>
        </section>
        <p class="text-fg/70 leading-relaxed">{{ t("speakers.hint") }}</p>
        <p v-if="!assigned" class="text-fg/70">{{ t("speakers.none") }}</p>
        <div v-for="(_, i) in names" :key="i" class="voice">
          <button
            class="listen"
            :disabled="samples[i] < 0"
            :aria-label="t('speakers.listen') + ' ' + label(i)"
            @click="preview(samples[i])"
          >
            <Square v-if="playing === samples[i]" /><Play v-else />
          </button>
          <span>{{ label(i) }}</span>
          <input
            v-model="names[i]"
            :data-testid="'voice-name-' + i"
            :aria-label="label(i)"
            maxlength="60"
            :placeholder="t('speakers.placeholder')"
          />
        </div>
        <button
          v-if="names.length < 32"
          class="text-accent flex items-center gap-1"
          @click="names.push('')"
        >
          <Plus class="size-4" /> {{ t("speakers.add") }}
        </button>
        <label
          v-if="review?.ai"
          class="flex items-center gap-2 cursor-pointer text-accent"
        >
          <input
            v-model="flaggedOnly"
            type="checkbox"
            data-testid="review-only"
            @change="
              expandTurns = true;
              limit = 50;
            "
          />
          {{ t("speakers.filter", { count: flagged.length }) }}
        </label>
        <details
          class="border-t border-fg/10 pt-3"
          :open="expandTurns"
          @toggle="expandTurns = ($event.target as HTMLDetailsElement).open"
        >
          <summary class="cursor-pointer">
            {{ t("speakers.turns") }} · {{ visible.length }}
          </summary>
          <div
            v-for="{ row, j } in visible.slice(0, limit)"
            :key="j"
            class="turn"
          >
            <button class="text-accent tabular-nums" @click="preview(j)">
              {{ formatTime(row.start) }}
            </button>
            <div class="text-fg/85">
              <p
                v-if="review"
                class="text-xs mb-1"
                :class="
                  !needsSpeakerReview(review.flags[j])
                    ? 'text-fg/60'
                    : 'text-accent'
                "
              >
                {{ t(status[review.flags[j]]) }}
              </p>
              {{ row.text }}
            </div>
            <select
              :data-testid="'speaker-row-' + j"
              :value="groups[j] ?? -1"
              :aria-label="t('speakers.manage') + ' ' + formatTime(row.start)"
              @change="assign(j, $event)"
            >
              <option :value="-1">{{ t("speakers.unknown") }}</option>
              <option v-for="(name, i) in names" :key="i" :value="i">
                {{ name.trim() || label(i) }}
              </option>
            </select>
          </div>
          <button
            v-if="limit < visible.length"
            class="text-accent"
            @click="limit += 50"
          >
            {{ t("speakers.more") }}
          </button>
        </details>
        <p class="text-xs leading-relaxed text-fg/65">
          {{ t("speakers.privacy") }}
        </p>
      </template>
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
      <div
        class="flex flex-wrap items-center justify-end gap-3 border-t border-fg/10 pt-4"
      >
        <button
          data-testid="speaker-skip"
          :disabled="saving"
          @click="close(resume)"
        >
          {{ resume ? t("speakers.skip") : t("common.close") }}
        </button>
        <button
          v-if="!busy && !resume && summary.hasSummary && !summary.isRunning"
          class="text-accent"
          :disabled="saving || !names.length"
          @click="save(true)"
        >
          {{ t("speakers.regenerate") }}
        </button>
        <button
          v-if="!busy"
          data-testid="speaker-save"
          class="reader-primary px-4 py-2"
          :disabled="saving || !names.length"
          @click="save(resume)"
        >
          {{ t(resume ? "speakers.confirm" : "speakers.save") }}
        </button>
      </div>
    </div>
  </BaseModal>
</template>

<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, watch } from "vue";
import { AudioLines, Play, Plus, Square } from "@lucide/vue";
import { invoke } from "@tauri-apps/api/core";
import BaseModal from "@/components/common/BaseModal.vue";
import { useI18n } from "@/composables/useI18n";
import { useTranscriptStore } from "@/stores/transcriptStore";
import { useSummaryStore } from "@/stores/summaryStore";
import { usePlayerStore } from "@/stores/playerStore";
import {
  needsSpeakerReview,
  sampleIndex,
  type Speakers,
  type SpeakerDraft,
} from "@/utils/speakers";
import { summaryService } from "@/services/summaryService";
import type { SummaryStatus } from "@/types/summary";
import { providerHost } from "@/utils/providerLocation";
import { formatTime } from "@/utils/formatters";
import type { Transcript } from "@/types/transcript";

const props = defineProps<{ source: Transcript; resume: boolean }>();
const { t } = useI18n();
const store = useTranscriptStore();
const player = usePlayerStore();
const summary = useSummaryStore();
const { path, speakers, created_at } = props.source;
const segments = ref(props.source.segments);
const review = ref(speakers?.review);
const status = {
  high: "speakers.high",
  dominant: "speakers.dominant",
  mixed: "speakers.mixed",
  unknown: "speakers.unknown",
  short: "speakers.short",
  split: "speakers.split",
  fallback: "speakers.basic",
} as const;
const draftId = ref<string>();
const flaggedOnly = ref(false);
const indexed = computed(() => segments.value.map((row, j) => ({ row, j })));
const flagged = computed(() =>
  indexed.value.filter(({ j }) => needsSpeakerReview(review.value?.flags[j])),
);
const visible = computed(() =>
  flaggedOnly.value ? flagged.value : indexed.value,
);
const identity = { path, revision: speakers?.revision ?? created_at };
const names = ref(speakers?.names.slice() ?? []);
const groups = ref<Speakers["groups"]>(
  speakers?.groups.slice() ?? segments.value.map(() => null),
);
const assigned = computed(() => groups.value.some((id) => id != null));
const samples = computed(() =>
  names.value.map((_, i) =>
    sampleIndex(
      { ...props.source, segments: segments.value },
      groups.value,
      i,
      review.value?.flags,
    ),
  ),
);
const limit = ref(50);
const expandTurns = ref(false);
const busy = ref(!speakers);
const saving = ref(false);
const error = ref("");
const playing = ref(-1);
let timer: ReturnType<typeof setTimeout> | undefined;
let disposed = false;
const label = (i: number) => t("speakers.number", { index: i + 1 });
const current = () =>
  !disposed &&
  player.mediaInfo?.path === path &&
  store.transcript === props.source;

interface Suggestion {
  group: number;
  name: string;
  introduction: boolean;
  evidence: number[];
}
const target = ref<SummaryStatus>();
const results = ref<Suggestion[]>();
const pending = ref<string>();
const nameFailed = ref(false);
const external = computed(() => {
  const s = target.value;
  return (
    !s ||
    s.remote ||
    s.provider !== "ollama" ||
    /[:-]cloud$/i.test(s.model.trim())
  );
});
let generation = 0;
let running: Promise<void> | undefined;
function cancelNames() {
  const id = pending.value;
  if (id) generation++;
  if (id) void invoke("speaker_names_cancel", { id }).catch(() => {});
}
function invalidate() {
  generation++;
  cancelNames();
  target.value = undefined;
  results.value = undefined;
  nameFailed.value = false;
}
async function prepareNames() {
  if (!assigned.value || !current()) return;
  const ticket = generation;
  const s = await summaryService.status().catch(() => undefined);
  if (!current() || ticket !== generation || !s?.configured || !s.model) return;
  target.value = s;
  if (!external.value) analyse();
  else if (props.source.model === "google-meet-live-thai")
    target.value = undefined;
}
function analyse() {
  const s = target.value;
  if (!s || !current() || pending.value || saving.value) return;
  const id = crypto.randomUUID();
  const ticket = generation;
  pending.value = id;
  nameFailed.value = false;
  running = invoke<Suggestion[]>("speaker_names", {
    request: {
      ...identity,
      id,
      draftId: draftId.value ?? null,
      provider: s.provider,
      model: s.model,
      baseUrl: s.base_url,
      allowRemote: external.value,
    },
  })
    .then((items) => {
      if (current() && ticket === generation) results.value = items;
    })
    .catch(() => {
      if (current() && ticket === generation) nameFailed.value = true;
    })
    .finally(() => {
      pending.value = undefined;
      running = undefined;
    });
}

onMounted(() => {
  if (busy.value) void detect(false);
  else void prepareNames();
});
async function detect(upgrade: boolean) {
  stop();
  invalidate();
  busy.value = true;
  error.value = "";
  try {
    const draft = await invoke<SpeakerDraft>("speaker_groups", identity);
    if (!current()) return;
    if (upgrade && !draft.review.ai) {
      error.value = t("speakers.offline");
      return;
    }
    const detected = draft.groups;
    segments.value = draft.segments;
    review.value = draft.review;
    draftId.value = draft.id;
    flaggedOnly.value = false;
    limit.value = 50;
    groups.value = detected;
    expandTurns.value = !assigned.value;
    names.value = Array.from(
      {
        length: detected.reduce<number>(
          (n, id) => Math.max(n, (id ?? -1) + 1),
          1,
        ),
      },
      () => "",
    );
  } catch {
    error.value = t("speakers.failed");
    if (!upgrade) names.value = [""];
    expandTurns.value = true;
  } finally {
    busy.value = false;
    void prepareNames();
  }
}

function assign(index: number, event: Event) {
  const value = Number((event.target as HTMLSelectElement).value);
  invalidate();
  groups.value[index] = value < 0 ? null : value;
}
function stop() {
  clearTimeout(timer);
  if (playing.value >= 0 && player.mediaInfo?.path === path) player.pause();
  playing.value = -1;
}
function preview(index: number) {
  const repeat = playing.value === index;
  stop();
  const row = segments.value[index];
  if (!current() || repeat || !row || row.end <= row.start) return;
  playing.value = index;
  player.seekAbsolute(row.start);
  player.play();
  timer = setTimeout(
    stop,
    Math.min(5, (row.end - row.start) / Math.max(player.speed, 0.1)) * 1000,
  );
}
watch(
  () => player.currentTime,
  (time) => {
    const row = segments.value[playing.value];
    if (row && time >= Math.min(row.end, row.start + 5)) stop();
  },
);
function close(resume = false) {
  if (saving.value) return;
  stop();
  invalidate();
  store.reviewVoices = false;
  store.speakerReview = null;
  if (
    resume &&
    !disposed &&
    player.mediaInfo?.path === path &&
    store.transcript?.path === path
  ) {
    if (running)
      void running.then(() => {
        if (player.mediaInfo?.path === path && store.transcript?.path === path)
          void summary.summarise();
      });
    else void summary.summarise();
  }
}
async function save(continueSummary: boolean) {
  if (!current() || saving.value) return;
  const trimmed = names.value.map((n) => n.trim());
  const filled = trimmed.filter(Boolean);
  if (
    new Set(filled).size !== filled.length ||
    filled.some((n) => /[[\]<>|:#`{}\u2028\u2029]/.test(n))
  ) {
    error.value = t("speakers.invalid");
    return;
  }
  if (
    !draftId.value &&
    speakers &&
    groups.value.every((g, i) => g === speakers.groups[i]) &&
    speakers.names.length === trimmed.length &&
    trimmed.every((name, i) => name === speakers.names[i])
  ) {
    close(continueSummary);
    return;
  }
  saving.value = true;
  try {
    const updated = await invoke<Transcript>("speaker_save", {
      ...identity,
      draftId: draftId.value,
      names: trimmed,
      groups: groups.value,
    });
    if (!current()) return;
    store.transcript = updated;
    saving.value = false;
    close(continueSummary && updated.path === path);
  } catch {
    error.value = t("speakers.saveFailed");
  } finally {
    saving.value = false;
  }
}
onScopeDispose(() => {
  disposed = true;
  invalidate();
  stop();
  if (busy.value) void invoke("speaker_cancel").catch(() => {});
});
</script>

<style scoped>
.voice,
.turn {
  display: grid;
  align-items: center;
  gap: 12px;
}
.voice {
  grid-template-columns: 32px max-content minmax(0, 1fr);
}
.turn {
  grid-template-columns: max-content minmax(0, 1fr) minmax(92px, 27%);
  border-bottom: 1px solid rgb(var(--velo-fg) / 0.08);
  padding: 10px 0;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.listen {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  color: rgb(var(--velo-accent));
  background: rgb(var(--velo-accent) / 0.12);
  border-radius: 50%;
}
.listen svg {
  width: 14px;
  height: 14px;
}
input:not([type="checkbox"]),
select {
  width: 100%;
  min-width: 0;
  border: 1px solid rgb(var(--velo-fg) / 0.12);
  border-radius: 10px;
  padding: 8px 10px;
  background: rgb(var(--velo-fg) / 0.04);
}
button:disabled {
  opacity: 0.4;
}
</style>
