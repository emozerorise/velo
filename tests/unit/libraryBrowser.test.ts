import { setLocale } from '@/composables/useI18n';
import { beforeEach, expect, it, vi } from 'vitest';
import { createPinia } from 'pinia';
import { nextTick } from 'vue';
import { mountView, TestNode } from './helpers/mountView';
import LibraryNameEditor from '@/components/library/LibraryNameEditor.vue';
import LibraryItemMenu from '@/components/library/LibraryItemMenu.vue';
import LibraryGroup from '@/components/library/LibraryGroup.vue';
import LibraryBrowser from '@/components/library/LibraryBrowser.vue';
import ReadingSidebar from '@/components/playlist/ReadingSidebar.vue';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { emptyLibrary } from '@/types/library';
beforeEach(() => setLocale('en'));
const ipc=vi.hoisted(()=>({invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>ipc);
it('puts the meeting title above its original filename only in the reader', async () => {
  const pinia = createPinia();
  const data = emptyLibrary();
  const name = 'การบันทึกการประชุม Meeting Title UAT-20261217_130000.mp4';
  data.recordings.push({
    id: 'uat', path: '/' + name, display_name: null, project_id: null,
    pinned: false, added_at: 0, duration: 100,
  });
  ipc.invoke.mockResolvedValueOnce(data);
  await useLibraryStore(pinia).initialize();
  const view = mountView(LibraryBrowser, { reader: true }, pinia);
  const labels = () => view.nodes().filter(n => n.tagName === 'SPAN').map(n => n.text);
  expect(labels()).toContain('UAT');
  expect(labels()).toContain(' · ' + name);
  view.updateProps({ reader: false });
  await nextTick();
  expect(labels()).toContain(name);
  expect(labels()).not.toContain('UAT');
  view.unmount();
});
it.each(['create','project'])('pointer-opened %s editor restores focus even when Safari does not focus clicks',async(kind)=>{
  vi.stubGlobal('document',{activeElement:null,addEventListener(){},removeEventListener(){}});
  try {
    const pinia=createPinia();const view=kind==='create'
      ? mountView(LibraryBrowser,{},pinia)
      : mountView(LibraryGroup,{group:{id:'p',name:'Team',collapsed:false,matching:0,total:0,items:[]}},pinia);
    if(kind==='project') {view.nodes().find(n=>n.props['aria-label']==='Actions: Team')!.trigger('click');await nextTick();}
    const opener=view.nodes().find(n=>kind==='create' ? n.props['aria-label']==='New project' : n.props['data-testid']==='project-rename')!;
    opener.trigger('click',{currentTarget:opener});await nextTick();
    view.find('name-cancel').trigger('click');await nextTick();
    await nextTick();
    const restored = kind === 'project' ? view.find('project-rename') : opener;
    expect(document.activeElement === (restored as unknown as Element)).toBe(true);view.unmount();
  } finally {vi.unstubAllGlobals();}
});
it('narrow library focuses its close button, wraps Tab and restores its opener',async()=>{
  const opener=new TestNode('BUTTON');const root=new TestNode('ROOT');root.children.push(opener);opener.parent=root;
  vi.stubGlobal('document',{activeElement:opener,addEventListener(){},removeEventListener(){}});
  try {
    const pinia=createPinia();useWorkspaceStore(pinia).narrow=true;
    const close=vi.fn();const view=mountView(ReadingSidebar,{open:false,onClose:close},pinia);
    view.updateProps({open:true});await nextTick();await nextTick();
    const first=view.nodes().find(n=>n.props['aria-label']==='Close playlist')!;
    expect(document.activeElement === (first as unknown as Element)).toBe(true);
    const last=view.nodes().filter(n=>n.tagName==='BUTTON').at(-1)!;last.focus();
    last.trigger('keydown',{key:'Tab',preventDefault(){},stopPropagation(){}});await nextTick();
    expect(document.activeElement === (first as unknown as Element)).toBe(true);
    first.trigger('keydown',{key:'Tab',shiftKey:true,preventDefault(){},stopPropagation(){}});await nextTick();
    expect(document.activeElement === (last as unknown as Element)).toBe(true);
    last.trigger('keydown',{key:'Escape',preventDefault(){},stopPropagation(){}});expect(close).toHaveBeenCalledOnce();
    view.updateProps({open:false});await nextTick();expect(document.activeElement === (opener as unknown as Element)).toBe(true);
    view.unmount();
  } finally {vi.unstubAllGlobals();}
});
it('Escape closes project actions and restores their trigger',async()=>{
  const pinia=createPinia();const store=useLibraryStore(pinia);ipc.invoke.mockResolvedValueOnce(emptyLibrary());await store.initialize();
  const view=mountView(LibraryGroup,{group:{id:'p',name:'Team',collapsed:false,matching:0,total:0,items:[]}},pinia);
  const action=view.nodes().find(n=>n.props['aria-label']==='Actions: Team')!;
  action.trigger('click');await nextTick();
  const rename=view.nodes().find(n=>n.props['data-testid']==='project-rename')!;
  rename.trigger('keydown',{key:'Escape',stopPropagation(){},preventDefault(){}});await nextTick();
  expect(action.props['aria-expanded']).toBe(false);expect(action.focusCount).toBe(1);view.unmount();
});
it('returns recording rename focus to the persistent row action, not the removed menu item',async()=>{
  vi.stubGlobal('document',{activeElement:null,addEventListener(){},removeEventListener(){}});
  try {
    const pinia=createPinia();const store=useLibraryStore(pinia);
    const data=emptyLibrary();data.recordings=[{id:'a',path:'/a.mp4',display_name:'Original',project_id:null,pinned:false,added_at:0,duration:null}];
    ipc.invoke.mockResolvedValueOnce(data);await store.initialize();
    const view=mountView(LibraryBrowser,{},pinia);
    const action=view.nodes().find(n=>String(n.props['aria-label']).includes(': Original'))!;
    action.focus();action.trigger('click');await nextTick();
    const rename=view.find('recording-rename');
    rename.focus();rename.trigger('click');await nextTick();
    view.find('name-cancel').trigger('click');await nextTick();
    expect(document.activeElement === (action as unknown as Element)).toBe(true);view.unmount();
  } finally {vi.unstubAllGlobals();}
});
it('returns focus to the invoking control when the name editor closes', async()=>{
  const trigger=new TestNode('BUTTON');const root=new TestNode('ROOT');root.children.push(trigger);trigger.parent=root;
  vi.stubGlobal('document',{activeElement:trigger,addEventListener(){},removeEventListener(){}});
  try {
    const view=mountView(LibraryNameEditor,{initial:'Team',label:'Rename',save:async()=>true},createPinia());
    await nextTick();expect(document.activeElement).toBe(view.find('name-input'));
    view.unmount();await nextTick();expect(document.activeElement).toBe(trigger);
  } finally {vi.unstubAllGlobals();}
});
it('search disables saved group collapse',()=>{
  const pinia=createPinia();const view=mountView(LibraryGroup,{searching:true,group:{id:'p',name:'Team',collapsed:false,matching:1,total:1,items:[]}},pinia);
  const button=view.nodes().find(n=>n.props['aria-expanded']===true)!;
  expect(button.props.disabled).toBe(true);view.unmount();
});
it('recording rename remains mounted when refreshed data moves the row',async()=>{
  const pinia=createPinia();const store=useLibraryStore(pinia);
  const data=emptyLibrary();data.recordings=[{id:'a',path:'/a.mp4',display_name:'Original',project_id:null,pinned:false,added_at:0,duration:null}];
  ipc.invoke.mockResolvedValueOnce(data).mockRejectedValueOnce({kind:'conflict',message:'stale'}).mockResolvedValueOnce({...data,recordings:[]});
  await store.initialize();
  const view=mountView(LibraryBrowser,{},pinia);
  const action=view.nodes().find(n=>String(n.props['aria-label']).includes(': Original'))!;
  (action.props.onClick as ()=>void)();await nextTick();
  const rename=view.find('recording-rename');
  (rename.props.onClick as ()=>void)();await nextTick();
  await (view.find('name-form').props.onSubmit as (e:unknown)=>Promise<void>)({preventDefault(){}});await nextTick();
  expect(view.find('name-input')).toBeTruthy();expect(store.snapshot.recordings).toEqual([]);view.unmount();
});
it('keeps draft when saving fails and cancels without saving',async()=>{
  const save=vi.fn().mockResolvedValue(false);const cancel=vi.fn();
  const view=mountView(LibraryNameEditor,{initial:'ประชุม',label:'Rename',save,onCancel:cancel},createPinia());
  await nextTick();
  await (view.find('name-form').props.onSubmit as (e:unknown)=>Promise<void>)({preventDefault(){}});
  expect(save).toHaveBeenCalledWith('ประชุม');expect(view.find('name-input')).toBeTruthy();
  (view.find('name-cancel').props.onClick as ()=>void)();expect(cancel).toHaveBeenCalledOnce();view.unmount();
});
it('rejects names longer than 120 Unicode characters',async()=>{
  const save=vi.fn();const view=mountView(LibraryNameEditor,{initial:'🙂'.repeat(121),label:'Rename',save},createPinia());
  await (view.find('name-form').props.onSubmit as (e:unknown)=>Promise<void>)({preventDefault(){}});
  expect(save).not.toHaveBeenCalled();view.unmount();
});

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn().mockResolvedValue(null) }));
it.each([['Macintosh', '⌘O'], ['Windows', 'Ctrl+O']])('shows both import actions and the file shortcut on %s', async (userAgent, shortcut) => {
  vi.stubGlobal('navigator', { userAgent });
  try {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const view = mountView(ReadingSidebar, { open: true }, createPinia());
    const file = view.nodes().find(n => n.props.title === 'Open file')!;
    const folder = view.nodes().find(n => n.props.title === 'Open folder')!;
    expect(file.children.map(n => n.text).join("")).toContain(shortcut);
    expect(folder.children.map(n => n.text).join("")).toContain('Open folder');
    file.trigger('click');
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ multiple: true }));
    folder.trigger('click');
    expect(open).toHaveBeenLastCalledWith({ directory: true, multiple: false });
    view.unmount();
  } finally { vi.unstubAllGlobals(); }
});

it('shows the current project and only moves after choosing another destination', async () => {
  const pinia = createPinia();
  const library = useLibraryStore(pinia);
  library.snapshot.projects = [{ id: 'p', name: 'Team', created_at: 0 }];
  const apply = vi.spyOn(library, 'apply').mockResolvedValue(true);
  const item = { id: 'a', path: '/a.mp4', display_name: null, project_id: null, pinned: false, added_at: 0, duration: null };
  const view = mountView(LibraryItemMenu, { item }, pinia);
  view.find('recording-move').trigger('click');
  await nextTick();
  expect(view.find('destination-none').props['aria-pressed']).toBe(true);
  expect(apply).not.toHaveBeenCalled();
  view.find('destination-p').trigger('click');
  expect(apply).toHaveBeenCalledWith({ type: 'move_recording', id: 'a', project_id: 'p' });
  view.unmount();
});

it('keeps removal separate and requires confirmation, with a way back', async () => {
  const pinia = createPinia();
  const library = useLibraryStore(pinia);
  const apply = vi.spyOn(library, 'apply').mockResolvedValue(true);
  const item = { id: 'a', path: '/a.mp4', display_name: null, project_id: null, pinned: false, added_at: 0, duration: null };
  const view = mountView(LibraryItemMenu, { item }, pinia);
  view.find('recording-remove').trigger('click');
  await nextTick();
  view.find('remove-cancel').trigger('click');
  await nextTick();
  expect(apply).not.toHaveBeenCalled();
  view.find('recording-remove').trigger('click');
  await nextTick();
  view.find('remove-confirm').trigger('click');
  expect(apply).toHaveBeenCalledWith({ type: 'remove_recording', id: 'a' });
  view.unmount();
});

it.each(['p', 'uncategorized'])('protects project deletion in %s', async id => {
  const pinia = createPinia();
  const apply = vi.spyOn(useLibraryStore(pinia), 'apply').mockResolvedValue(true);
  const group = { id, name: 'Team', collapsed: true, matching: 0, total: 0, items: [] };
  const view = mountView(LibraryGroup, { group }, pinia);
  view.find('project-actions').trigger('click');
  await nextTick();
  expect(view.find('project-add')).toBeTruthy();
  if (id === 'uncategorized') {
    expect(view.nodes().some(n => ['project-delete', 'project-rename'].includes(String(n.props['data-testid'])))).toBe(false);
  } else {
    view.find('project-delete').trigger('click');
    await nextTick();
    view.find('project-cancel').trigger('click');
    await nextTick();
    expect(apply).not.toHaveBeenCalled();
    view.find('project-delete').trigger('click');
    await nextTick();
    view.find('project-confirm').trigger('click');
    expect(apply).toHaveBeenCalledWith({ type: 'delete_project', id });
  }
  view.unmount();
});

it.each([
  ['create', 'Create', '', true],
  ['rename', 'Save', 'Team', false],
  ['move', 'Create and move', 'Team', false],
] as const)('labels the %s project form and prevents empty submissions', async (mode, action, initial, disabled) => {
  const save = vi.fn().mockResolvedValue(true);
  const view = mountView(LibraryNameEditor, { mode, initial, label: 'Project', save }, createPinia());
  expect(view.find('name-input').props.placeholder).toBe('Project name');
  expect(view.find('name-save').text).toBe(action);
  expect(view.find('name-save').props.disabled).toBe(disabled);
  await (view.find('name-form').props.onSubmit as (e: unknown) => Promise<void>)({ preventDefault() {} });
  expect(save).toHaveBeenCalledTimes(disabled ? 0 : 1);
  view.unmount();
});

it('offers both native pickers from one reader control', async () => {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const view = mountView(ReadingSidebar, { open: false, reader: true }, createPinia());
  for (const [name, options] of [
    ['Open file', { multiple: true }],
    ['Open folder', { directory: true, multiple: false }],
  ] as const) {
    view.find('reader-import').trigger('click');
    await nextTick();
    view.nodes().find(n => n.props.title === name)!.trigger('click');
    await nextTick();
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining(options));
    expect(view.find('reader-import').props['aria-expanded']).toBe(false);
  }
  view.unmount();
});
