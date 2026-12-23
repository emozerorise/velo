<template>
  <div class="flex flex-col flex-1 min-h-0" :class="{ compact: reader }">
    <div class="filters px-4 pt-5 pb-2" :class="{ 'space-y-3': !reader }">
      <div class="sortline flex items-center justify-between"><h2 class="text-base font-semibold text-fg">{{ t('library.title') }} <span class="text-fg/40 font-normal">{{ reader && query ? matching + '/' : '' }}{{ library.snapshot.recordings.length }}</span></h2>
        <button class="text-accent p-1 rounded-md hover:bg-accent/10" :disabled="!library.writesEnabled" :aria-label="t('library.newProject')" :aria-expanded="creating" :title="t('library.newProject')" @click="startCreate"><FolderPlus class="w-5 h-5" /></button></div>
      <LibraryNameEditor v-if="creating" mode="create" initial="" :label="t('library.newProject')" :save="create" @saved="creating=false" @cancel="creating=false" />
      <label class="search flex items-center gap-2 border border-fg/15 rounded-lg px-2 bg-chrome/80 focus-within:ring-2 focus-within:ring-accent"><Search class="w-4 h-4 text-fg/40" /><input v-model="query" type="search" class="min-w-0 flex-1 py-2 text-sm bg-transparent outline-none text-fg" :placeholder="t('library.search')" :aria-label="t('library.search')" /></label>
      <div class="sorting flex items-center justify-between gap-1 text-xs text-fg/50">
        <ArrowDownWideNarrow v-if="reader" class="size-4" />
        <span v-else>{{ matching }}/{{ library.snapshot.recordings.length }}</span><select class="bg-transparent text-fg/75 text-sm rounded p-1 max-w-[170px]" :aria-label="t('library.sort')" :value="library.snapshot.preferences.sort" :disabled="!library.writesEnabled" @change="sort"><option class="bg-chrome" value="added">{{ t('library.added') }}</option><option class="bg-chrome" value="played">{{ t('library.played') }}</option><option class="bg-chrome" value="name">{{ t('library.name') }}</option></select></div>
      <LibraryNameEditor v-if="library.renameTarget" :key="library.renameTarget.id" :initial="library.renameTarget.initial" :label="t('library.rename')" :save="rename" @saved="library.renameTarget=null" @cancel="library.renameTarget=null" />
      <p v-if="library.loading" class="text-xs text-fg/50">{{ t('library.loading') }}</p>
      <div v-if="library.error" role="alert" class="text-xs p-2 rounded-lg bg-danger/10 text-danger"><p>{{ t('library.error') }}</p><p class="mt-1 break-words">{{ library.error }}</p><button class="underline mt-1" @click="library.retryLoad()">{{ t('library.retry') }}</button></div>
    </div>
    <div class="flex-1 min-h-0 overflow-y-auto px-2 pb-3">
      <section v-if="view.pinned.length" class="mb-4"><h3 class="px-3 py-2 text-xs text-fg/50 flex gap-2 items-center"><Pin class="w-3 h-3" />{{ t('library.pinned') }}</h3><LibraryRow v-for="item in view.pinned" :key="item.id" :item="item" :reader="reader" /></section>
      <LibraryGroup v-for="group in view.groups.filter(g=>!query.trim() || g.matching)" :key="group.id" :group="group" :reader="reader" :searching="!!query.trim()" />
      <p v-if="!matching && !library.loading" class="text-sm text-fg/45 text-center py-7 px-3">{{ query.trim() ? t('library.noResults') : t('library.empty') }}</p>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowDownWideNarrow, FolderPlus, Pin, Search } from '@lucide/vue';
import { useLibraryStore } from '@/stores/libraryStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useI18n } from '@/composables/useI18n';
import { visibleLibrary } from '@/utils/libraryView';
import type { LibrarySort } from '@/types/library';
import LibraryGroup from './LibraryGroup.vue';
import LibraryRow from './LibraryRow.vue';
import LibraryNameEditor from './LibraryNameEditor.vue';
defineProps<{ reader?: boolean }>();
const library=useLibraryStore(), settings=useSettingsStore(), {t}=useI18n();
const query=ref(''), creating=ref(false);
const view=computed(()=>visibleLibrary(library.snapshot,query.value,settings.history.recent_files));
const matching=computed(()=>view.value.groups.reduce((n,g)=>n+g.matching,0));
function startCreate(event:MouseEvent) {(event.currentTarget as HTMLButtonElement).focus();creating.value=true;}
function create(name:string) {return library.apply({type:'create_project',id:crypto.randomUUID(),name});}
function rename(name:string) {const target=library.renameTarget;return target ? library.apply({type:'rename_recording',id:target.id,name}) : Promise.resolve(false);}
async function sort(event:Event) {const select=event.target as HTMLSelectElement;if(!await library.setSort(select.value as LibrarySort))select.value=library.snapshot.preferences.sort;}
</script>

<style scoped>
.compact .filters { display:grid; grid-template-columns:minmax(0,1fr) 30px; padding:0 16px 4px; }
.compact .filters > * { grid-column:1 / -1; min-width:0; }
.compact .search { grid-row:1; margin:0 0 16px; height:37px; border-radius:11px; border-color:transparent; background:rgb(var(--velo-fg)/.06); }
.compact .search input,.compact h2 { font-size:13px; }
.compact h2 { color:rgb(var(--velo-fg)/.61); font-weight:540; }
.compact .sortline { grid-area:2 / 1; height:30px; }
.compact .sortline button { color:rgb(var(--velo-fg)/.61); padding:6px; }
@media (hover: hover) {
  .compact .filters:not(:hover):not(:focus-within) .sortline button[aria-expanded=false] { opacity:0; }
}
.compact .sortline svg { width:16px; height:16px; }
.compact .sorting { grid-area:2 / 2; position:relative; width:29px; height:30px; justify-content:center; margin:0; border-radius:8px; }
.compact .sorting:focus-within { outline:2px solid rgb(var(--velo-accent)); }
.compact .sorting select { position:absolute; inset:0; width:100%; opacity:0; cursor:pointer; }
.compact > div:last-child { padding-inline:10px; }
.compact :deep(.record.active) { background:rgb(var(--velo-fg)/.06); border-color:transparent; }
.compact :deep(.record .entry) { padding:9px; gap:9px; font-size:13.5px; line-height:1.5; }
.compact :deep(.record .entry .name) { font-size:inherit; line-height:inherit; }
.compact :deep(.record.active .name) { font-weight:550; color:rgb(var(--velo-fg)); }
.compact :deep(.record .info) { font-size:11.5px; margin-top:1px; color:rgb(var(--velo-fg)/.61); }
.compact :deep(.group-toggle) { font-size:13px; font-weight:520; gap:7px; }
</style>
