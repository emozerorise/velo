<template>
  <header class="meeting-heading" :class="{ compact }">
    <h1 :title="filename">{{ title }}</h1>
    <div v-if="date || duration" class="metadata">
      <span v-if="date"><CalendarDays />{{ date }}</span>
      <span v-if="duration"><Clock3 />{{ duration }}</span>
    </div>
  </header>
</template>

<script setup lang="ts">
import { CalendarDays, Clock3 } from '@lucide/vue';
defineProps<{ title: string; filename: string; date: string; duration: string; compact?: boolean }>();
</script>

<style scoped>
.meeting-heading {
  flex: none;
  padding: 27px var(--reader-pad) 25px;
  background: rgb(var(--velo-surface));
}
h1 {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
  text-wrap: balance;
  font-size: clamp(25px, 3.1vw, 33px);
  line-height: 1.37;
  letter-spacing: -0.6px;
  font-weight: 640;
}
.metadata, .metadata span {
  display: flex;
  align-items: center;
  gap: 6px;
}
.metadata {
  margin-top: 7px;
  flex-wrap: wrap;
  column-gap: 17px;
  font-size: 13px;
  color: rgb(var(--velo-fg)/.61);
}
svg { width: 14px; height: 14px; stroke-width: 1.8; }
.compact { padding-block: 22px 12px; }
.compact h1 {
  font-size: clamp(22px, 2.25vw, 28px);
  text-wrap: wrap;
}
@media (max-height: 800px) {
  .meeting-heading { padding-block: 14px; }
  .compact { padding-block: 14px 8px; }
  h1 { font-size: 25px; }
}
@media (max-height: 650px) {
  .meeting-heading { padding-block: 10px; }
  h1, .compact h1 { font-size: 20px; -webkit-line-clamp: 1; }
  .metadata { margin-top: 4px; font-size: 12px; }
}
@media (max-height: 510px) {
  .metadata { display: none; }
}
</style>
