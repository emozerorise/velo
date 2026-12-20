import { expect, it, vi } from 'vitest';
import { readCaptionRows, makeCaptionTracker } from '../../extensions/velo-meet-captions/captions.js';

function el(text = '', children = [], visible = true) {
  return { textContent: text || children.map(c => c.textContent).join(' '), children, getClientRects: () => visible ? [1] : [], hidden: false, querySelector: () => null, querySelectorAll: () => [] };
}
it('picks a name and speech only from visible caption rows', () => {
  const good = el('', [el('Ann'), el('Please send the report today')]);
  const foreign = el('', [el('Hidden'), el('Should never be read here')], false);
  expect(readCaptionRows([el('', [good, foreign])])).toEqual([{ element: good, speaker: 'Ann', text: 'Please send the report today' }]);
});
it('does not read toolbar text from a caption wrapper in named-only mode', () => {
  const control = el('', [el('arrow_downward'), el('Jump to bottom')]);
  expect(readCaptionRows([el('', [control])], { namedOnly: true })).toEqual([]);
});
it('reads a Meet caption row with an avatar and a direct-text caption body', () => {
  const name = el('Sample Speaker');
  const speech = el('This is a test.');
  const row = el('', [el('', [el(), name]), speech]);
  row.querySelector = selector => {
    if (selector === '.NWpY1d') return name;
    if (selector === '.ygicle') return speech;
    return null;
  };
  name.closest = () => row;
  const region = el('', [row]);
  region.querySelectorAll = selector => selector === '.nMcdL' ? [row] : [];
  expect(readCaptionRows([region], { namedOnly: true })).toEqual([{ element: row, speaker: 'Sample Speaker', text: 'This is a test.' }]);
});
it('sends a revision under the same ID and ignores unchanged snapshots', () => {
  const tracker = makeCaptionTracker();
  const caption = { element: {}, speaker: 'Ann', text: 'Please send the' };
  const first = tracker.observe([caption]);
  expect(first).toHaveLength(1);
  expect(tracker.observe([caption])).toEqual([]);
  const update = tracker.observe([{ ...caption, text: 'Please send the report' }]);
  expect(update[0]).toMatchObject({ id: first[0].id, text: 'Please send the report' });
});

const room = 'https://meet.google.com/abc-defg-hij';
const popup = { url: 'chrome-extension://test/popup.html' };
const selected = { tab: { id: 42 }, url: room, frameId: 0 };

async function mockWorker() {
  vi.resetModules();
  const session = new Map();
  const fetch = vi.fn();
  const create = vi.fn(async () => ({ id: 43 }));
  const update = vi.fn(async () => {});
  const remove = vi.fn(async () => {});
  const active = { id: 42, url: room };
  let receive;
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('chrome', {
    storage: { session: {
      get: async keys => Object.fromEntries([keys].flat().map(key => [key, session.get(key)])),
      set: async values => Object.entries(values).forEach(([key, value]) => session.set(key, value)),
      remove: async key => session.delete(key),
    } },
    tabs: {
      query: async () => [active],
      create,
      update,
      remove,
      sendMessage: async () => {},
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} },
    },
    scripting: { executeScript: async () => {} },
    runtime: {
      getURL: path => `chrome-extension://test/${path}`,
      onMessage: { addListener: listener => { receive = listener; } },
    },
  });
  await import('../../extensions/velo-meet-captions/worker.js');
  const send = (message, sender = popup) => new Promise(resolve => receive(message, sender, resolve));
  return { session, send, fetch, create, update, remove, active };
}

it('keeps only speaker names from the selected room during a standalone test', async () => {
  try {
    const { session, send, fetch } = await mockWorker();
    expect(await send({ type: 'start-test' })).toEqual({ ok: true });
    expect(await send({ type: 'mode' }, selected)).toEqual({ ok: true, mode: 'names' });
    expect(await send({ type: 'speaker-names', names: ['Wrong tab'] }, { ...selected, tab: { id: 43 } })).toEqual({ ok: false });
    expect(await send({ type: 'speaker-names', names: ['Wrong room'] }, { ...selected, url: 'https://meet.google.com/xyz-defg-hij' })).toEqual({ ok: false });
    expect(await send({ type: 'captions', captions: [{ text: 'Private sample' }] }, selected)).toEqual({ ok: false });
    expect(await send({ type: 'speaker-names', names: ['Ann', 'กานต์', 'Ann'] }, selected)).toEqual({ ok: true });
    expect(await send({ type: 'status' })).toMatchObject({ mode: 'names', names: ['Ann', 'กานต์'] });
    expect(JSON.stringify([...session])).not.toContain('Private sample');
    expect(fetch).not.toHaveBeenCalled();
    expect(await send({ type: 'unpair' })).toEqual({ ok: true });
    expect(session.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('binds the caption-only bot to its muted tab and preserves alternating speaker turns', async () => {
  try {
    const { active, session, send, fetch, create, update, remove } = await mockWorker();
    expect(await send({ type: 'open-bot', url: 'https://not-meet.example/abc-defg-hij' })).toMatchObject({ ok: false });
    expect(create).not.toHaveBeenCalled();
    expect(await send({ type: 'open-bot', url: `${room}?authuser=2` })).toEqual({ ok: true });
    expect(create).toHaveBeenCalledWith({ url: room });
    expect(update).toHaveBeenCalledWith(43, { muted: true });
    expect(await send({ type: 'start-bot' })).toMatchObject({ ok: false });
    active.id = 43;
    const bot = { ...selected, tab: { id: 43 } };
    expect(await send({ type: 'start-bot' })).toEqual({ ok: true });
    const turns = [
      { id: 'one', speaker: 'Ann', text: 'First sample' },
      { id: 'two', speaker: 'กานต์', text: 'Second sample' },
      { id: 'three', speaker: 'Ann', text: 'Third sample' },
    ];
    expect(await send({ type: 'captions', captions: turns }, selected)).toEqual({ ok: false });
    expect(await send({ type: 'captions', captions: turns }, bot)).toEqual({ ok: true });
    const corrected = { ...turns[0], text: 'First sample revised' };
    await send({ type: 'captions', captions: [corrected] }, bot);
    expect(await send({ type: 'status' })).toMatchObject({ mode: 'bot', rows: [corrected, turns[1], turns[2]] });
    expect(fetch).not.toHaveBeenCalled();
    expect(await send({ type: 'stop-bot' })).toEqual({ ok: true });
    expect(remove).toHaveBeenCalledWith(43);
    expect(session.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});
