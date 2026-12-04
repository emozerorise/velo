import { beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { ingestMedia, playLibraryRecording } from '@/services/mediaIngestion';
import { useLibraryStore } from '@/stores/libraryStore';
import { usePlayerStore } from '@/stores/playerStore';
import { usePlaylistStore } from '@/stores/playlistStore';
import { emptyLibrary } from '@/types/library';
const ipc=vi.hoisted(()=>({invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>ipc);
beforeEach(()=>{setActivePinia(createPinia());ipc.invoke.mockReset().mockImplementation(async(command:string,args:Record<string,unknown>)=>{
    if(command==='library_load') return emptyLibrary();
    if(command==='library_media_exists') return true;
    if(command==='library_mutate') return {...emptyLibrary(),revision:Number(args.expectedRevision)+1};
});});
it('selects a library path once without re-registering or changing queue order',async()=>{
    const queue=usePlaylistStore();queue.addFiles(['/first.mp4','/second.mp4']);ipc.invoke.mockClear();
    await playLibraryRecording('/second.mp4');
    expect(queue.currentItem?.path).toBe('/second.mp4');expect(queue.items.map(r=>r.path)).toEqual(['/first.mp4','/second.mp4']);
    expect(ipc.invoke.mock.calls.filter(c=>c[0]==='player_load_file')).toHaveLength(1);
    expect(ipc.invoke.mock.calls.some(c=>c[0]==='library_mutate')).toBe(false);
});
it('new library selection does not autoplay twice',async()=>{
    await playLibraryRecording('/new.mp4');
    expect(ipc.invoke.mock.calls.filter(c=>c[0]==='player_load_file')).toHaveLength(1);
});
it('failed persistence still permits direct playback without claiming save',async()=>{
    ipc.invoke.mockImplementation(async(command:string)=>{if(command==='library_load')throw new Error('corrupt');});
    await ingestMedia(['/a.mp4']);expect(usePlaylistStore().currentItem?.path).toBe('/a.mp4');
    expect(useLibraryStore().writesEnabled).toBe(false);
});
it('missing recording is retained and does not start playback',async()=>{
    ipc.invoke.mockResolvedValueOnce(false);expect(await playLibraryRecording('/missing.mp4')).toBe(false);
    expect(useLibraryStore().unavailable).toEqual(['/missing.mp4']);expect(usePlaylistStore().items).toEqual([]);
});


function loaded(path: string) {
  return { path, file_name: path, duration: 60, width: 0, height: 0,
    video_codec: null, audio_codec: 'aac', fps: 0, hwdec_current: null };
}

async function libraryWith(paths: string[]) {
  const library = useLibraryStore();
  await library.initialize();
  library.snapshot.recordings = paths.map(path => ({
    id: path, path, display_name: null, project_id: null, pinned: false, added_at: 1, duration: 60,
  }));
  usePlaylistStore().addFiles(paths);
  usePlayerStore().mediaInfo = loaded(paths[0]);
  ipc.invoke.mockClear();
  return library;
}

it('closes the last removed recording and opens the next import without reviving it', async () => {
  const library = await libraryWith(['/a.mp4']);
  const player = usePlayerStore();
  player.state = 'playing';
  player.duration = 60;
  player.currentTime = 24;
  expect(await library.apply({type:'remove_recording', id:'/a.mp4'})).toBe(true);
  expect(ipc.invoke.mock.calls.map(c => c[0])).toEqual(['library_mutate','player_stop']);
  expect(player.mediaInfo).toBeNull();
  expect([player.state,player.currentTime,player.duration]).toEqual(['idle',0,0]);
  expect(usePlaylistStore().items).toEqual([]);
  await ingestMedia(['/new.mp4']);
  expect(usePlaylistStore().currentItem?.path).toBe('/new.mp4');
});

it('keeps the current recording when another entry is removed', async () => {
  const library = await libraryWith(['/a.mp4','/b.mp4']);
  const queue = usePlaylistStore();
  ipc.invoke.mockResolvedValueOnce(undefined).mockResolvedValueOnce({
    ...library.snapshot, recordings: [library.snapshot.recordings[1]], revision: 2,
  });
  queue.playIndex(1);
  usePlayerStore().mediaInfo = loaded('/b.mp4');
  await library.apply({type:'remove_recording', id:'/a.mp4'});
  expect(queue.currentItem?.path).toBe('/b.mp4');
  expect(usePlayerStore().mediaInfo?.path).toBe('/b.mp4');
  expect(ipc.invoke).not.toHaveBeenCalledWith('player_stop');
});

it('keeps playback and the queue on a failed removal', async () => {
  const library = await libraryWith(['/a.mp4']);
  ipc.invoke.mockRejectedValueOnce(new Error('disk full'));
  expect(await library.apply({type:'remove_recording', id:'/a.mp4'})).toBe(false);
  expect(usePlayerStore().mediaInfo?.path).toBe('/a.mp4');
  expect(usePlaylistStore().currentItem?.path).toBe('/a.mp4');
  expect(ipc.invoke).not.toHaveBeenCalledWith('player_stop');
});

it('does not autoplay a neighbour after removal and selects the next newly imported file', async () => {
  const library = await libraryWith(['/a.mp4','/b.mp4']);
  ipc.invoke.mockResolvedValueOnce({
    ...library.snapshot, recordings: [library.snapshot.recordings[1]], revision: 2,
  });
  await library.apply({type:'remove_recording', id:'/a.mp4'});
  const queue = usePlaylistStore();
  expect(queue.items.map(item => item.path)).toEqual(['/b.mp4']);
  expect(queue.currentItem).toBeNull();
  await ingestMedia(['/new.mp4']);
  expect(queue.currentItem?.path).toBe('/new.mp4');
});
