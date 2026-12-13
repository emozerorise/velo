import { readFileSync } from 'node:fs';
import { prepareMeetAudio } from './meet-audio-page.mjs';

const parser = readFileSync(new URL('../../extensions/velo-meet-captions/captions.js', import.meta.url), 'utf8')
  .replace(/^export (?=function )/gm, '');
const cdpPort = Number(process.env.VELO_MEET_CHROME_PORT ?? 47820);
const localChrome = `http://127.0.0.1:${cdpPort}`;

async function chromeRequest(path, method = 'GET') {
  const response = await fetch(`${localChrome}${path}`, { method, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Chrome debugging endpoint unavailable');
  return response;
}

function connectPage(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    let sequence = 0;
    const deadline = setTimeout(() => socket.close(), 5000);
    socket.addEventListener('open', () => {
      clearTimeout(deadline);
      resolve({
        command(method, params) {
          return new Promise((success, fail) => {
            if (socket.readyState !== WebSocket.OPEN) return fail(new Error('Chrome disconnected'));
            const id = ++sequence;
            const timer = setTimeout(() => {
              pending.delete(id);
              fail(new Error('Chrome page response timed out'));
            }, 5000);
            pending.set(id, { success, fail, timer });
            socket.send(JSON.stringify({ id, method, params }));
          });
        },
        close() { socket.close(); },
      });
    });
    function disconnected() {
      clearTimeout(deadline);
      reject(new Error('Chrome disconnected'));
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.fail(new Error('Chrome disconnected'));
      }
      pending.clear();
    }
    socket.addEventListener('close', disconnected);
    socket.addEventListener('error', disconnected);
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) entry.fail(new Error('Chrome page command failed'));
      else entry.success(message.result);
    });
  });
}

export async function openChromeRoom(url, mode = 'captions') {
  const target = await (await chromeRequest(`/json/new?${encodeURIComponent('about:blank')}`, 'PUT')).json();
  const debug = new URL(target.webSocketDebuggerUrl);
  if (debug.protocol !== 'ws:' || debug.host !== `127.0.0.1:${cdpPort}` || !/^[a-f0-9]+$/i.test(target.id)) {
    throw new Error('Expected a local Chrome page');
  }
  const virtual = mode === 'audio' && Boolean(process.env.VELO_MEET_AUDIO_CONTAINER);
  const room = JSON.stringify(new URL(url).pathname);
  let page;
  const close = async () => {
    page?.close();
    await chromeRequest(`/json/close/${target.id}`);
  };
  try {
    page = await connectPage(debug.href);
    if (mode === 'audio') {
      await page.command('Page.enable');
      await page.command('Page.addScriptToEvaluateOnNewDocument', {
        source: `(${prepareMeetAudio.toString()})(${room}, ${virtual})`,
      });
    }
    await page.command('Page.navigate', { url });
  } catch (error) {
    await close().catch(() => {});
    throw error;
  }
  const expression = mode === 'audio'
    ? `(() => {
      if (!window.__veloReadMeetAudio) (${prepareMeetAudio.toString()})(${room}, ${virtual});
      return window.__veloReadMeetAudio?.() ?? { inCall: false, frames: [] };
    })()`
    : `(() => {
    if (location.origin !== 'https://meet.google.com' || location.pathname !== ${room}) return { inCall: false, rows: [] };
    ${parser}
    const inCall = [...document.querySelectorAll('button[aria-label]')].some(button =>
      /^(Leave call|ออกจากสาย|ออกจากการโทร)$/i.test(button.getAttribute('aria-label')) && button.getClientRects().length);
    if (!inCall) return { inCall, rows: [] };
    const state = globalThis.__veloCaptionBot ??= { rows: new WeakMap(), sequence: 0 };
    const rows = readCaptionRows(captionRegions(document), { namedOnly: true }).map(({ element, speaker, text }) => {
      let row = state.rows.get(element);
      if (row?.speaker !== speaker) {
        row = { id: String(++state.sequence), speaker };
        state.rows.set(element, row);
      }
      return { ...row, text };
    });
    return { inCall, rows };
  })()`;
  return {
    read: async () => {
      const result = await page.command('Runtime.evaluate', { expression, returnByValue: true });
      if (result.exceptionDetails) throw new Error('Meet page data is unavailable');
      return result.result.value;
    },
    close,
  };
}
