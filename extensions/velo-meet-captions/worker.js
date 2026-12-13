const key = 'meetPair';
const botKey = 'meetBotTab';
const roomCode = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i;
const meetOrigin = 'https://meet.google.com';
let operations = Promise.resolve();

function meetRoom(url) {
  try {
    const target = new URL(url);
    if (target.origin === meetOrigin && !target.username && !target.password &&
        roomCode.test(target.pathname.slice(1))) return target.pathname.toLowerCase();
  } catch {
    // Chrome omits the active tab URL when the extension has no access to it.
  }
  return null;
}

function enqueue(operation) {
  const result = operations.then(operation);
  operations = result.catch(() => {});
  return result;
}

async function post(pair, captions) {
  const response = await fetch(`http://127.0.0.1:${pair.port}/v1/captions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pair.token}` },
    body: JSON.stringify({ captions }),
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) throw new Error('Velo ไม่รับรหัสนี้หรือหยุดบันทึกแล้ว');
}

async function unpair() {
  const { [key]: pair } = await chrome.storage.session.get(key);
  await chrome.storage.session.remove(key);
  if (pair) await chrome.tabs.sendMessage(pair.tabId, { type: 'velo:stop' }).catch(() => {});
}

async function selectedRoom() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const room = meetRoom(tab?.url);
  if (!tab?.id || !room) throw new Error('เปิดแท็บห้อง Google Meet ที่ต้องการก่อน');
  return { tabId: tab.id, room };
}

async function openBot(input) {
  const room = roomCode.test(input) ? `/${input.toLowerCase()}` : meetRoom(input);
  if (!room) throw new Error('ใส่ลิงก์หรือรหัสห้อง Google Meet');
  const state = await chrome.storage.session.get([key, botKey]);
  if (state[key] || state[botKey]) throw new Error('หยุดรอบที่เปิดอยู่ก่อนสร้างแท็บบอทใหม่');
  const tab = await chrome.tabs.create({ url: `${meetOrigin}${room}` });
  try {
    await chrome.tabs.update(tab.id, { muted: true });
    await chrome.storage.session.set({ [botKey]: { tabId: tab.id, room } });
  } catch (error) {
    await chrome.tabs.remove(tab.id).catch(() => {});
    throw error;
  }
}

function mergeCaptionRows(existing, captions) {
  const rows = new Map(existing.map(row => [row.id, row]));
  for (const caption of captions.slice(0, 12)) {
    const { id, speaker, text } = caption ?? {};
    if (typeof id === 'string' && id.length <= 80 && typeof speaker === 'string' &&
        speaker.trim() && speaker.length <= 80 && typeof text === 'string' &&
        text.trim() && text.length <= 2000) rows.set(id, { id, speaker, text });
  }
  return [...rows.values()].slice(-100);
}

async function observeRoom(session) {
  await unpair();
  await chrome.storage.session.set({ [key]: session });
  try {
    await chrome.scripting.executeScript({ target: { tabId: session.tabId }, files: ['observer.js'] });
  } catch (error) {
    await unpair();
    throw error;
  }
}

async function pairSelectedTab(code) {
  const parsed = /^(\d{1,5}):([0-9a-f]{32})$/.exec(code.trim());
  const port = Number(parsed?.[1]);
  if (!parsed || !(port >= 1024 && port <= 65535)) throw new Error('รหัสเชื่อมต่อไม่ถูกต้อง');
  const pair = { ...await selectedRoom(), mode: 'paired', port, token: parsed[2] };
  await post(pair, []);
  await observeRoom(pair);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const popup = sender.url === chrome.runtime.getURL('popup.html');
  async function handle() {
    const { [key]: pair, [botKey]: bot } = await chrome.storage.session.get([key, botKey]);
    const mode = pair?.mode ?? (pair ? 'paired' : null);
    if (popup && message.type === 'open-bot') {
      await openBot(String(message.url ?? '').trim());
      return { ok: true };
    }
    if (popup && message.type === 'start-bot') {
      const selected = await selectedRoom();
      if (!bot || selected.tabId !== bot.tabId || selected.room !== bot.room || pair) {
        throw new Error('เปิดส่วนขยายจากแท็บบอทที่สร้างไว้');
      }
      await observeRoom({ ...bot, mode: 'bot', rows: [] });
      return { ok: true };
    }
    if (popup && message.type === 'stop-bot') {
      if (mode === 'bot') await unpair();
      if (bot) {
        await chrome.storage.session.remove(botKey);
        await chrome.tabs.remove(bot.tabId).catch(() => {});
      }
      return { ok: true };
    }
    if (popup && message.type === 'pair') {
      if (bot) throw new Error('ออกจากแท็บบอทก่อนเชื่อมต่อ Velo');
      await pairSelectedTab(String(message.code ?? ''));
      return { ok: true };
    }
    if (popup && message.type === 'start-test') {
      if (bot) throw new Error('ใช้ปุ่มเริ่มอ่านคำบรรยายในโหมดบอท');
      await observeRoom({ ...await selectedRoom(), mode: 'names', names: [] });
      return { ok: true };
    }
    if (popup && message.type === 'unpair') {
      await unpair();
      return { ok: true };
    }
    if (popup && message.type === 'status') {
      return { ok: true, mode, names: pair?.names ?? [], rows: pair?.rows ?? [], botRoom: bot?.room.slice(1) };
    }
    if (!pair || sender.tab?.id !== pair.tabId || sender.frameId !== 0 ||
        meetRoom(sender.url) !== pair.room) {
      return { ok: false };
    }
    if (message.type === 'mode') return { ok: true, mode };
    if (mode === 'names') {
      if (message.type !== 'speaker-names' || !Array.isArray(message.names)) return { ok: false };
      const names = message.names.slice(0, 12)
        .filter(name => typeof name === 'string' && name.length <= 80)
        .map(name => name.trim()).filter(Boolean);
      await chrome.storage.session.set({ [key]: { ...pair, names: [...new Set([...pair.names, ...names])].slice(0, 20) } });
      return { ok: true };
    }
    if (message.type !== 'captions' || !Array.isArray(message.captions)) return { ok: false };
    if (mode === 'bot') {
      const rows = mergeCaptionRows(pair.rows, message.captions);
      await chrome.storage.session.set({ [key]: { ...pair, rows } });
      return { ok: true };
    }
    try {
      await post(pair, message.captions.slice(0, 12));
      return { ok: true };
    } catch (error) {
      await unpair();
      throw error;
    }
  }
  void enqueue(handle).then(sendResponse, error => sendResponse({ ok: false, message: error.message }));
  return true;
});

async function clearTab(tabId) {
  const { [key]: pair } = await chrome.storage.session.get(key);
  if (pair?.tabId === tabId) await unpair();
}
async function clearBot(tabId, newUrl) {
  const { [botKey]: bot } = await chrome.storage.session.get(botKey);
  if (bot?.tabId === tabId && meetRoom(newUrl) !== bot.room) await chrome.storage.session.remove(botKey);
}
chrome.tabs.onRemoved.addListener(tabId => {
  void enqueue(async () => {
    await clearTab(tabId);
    await clearBot(tabId);
  });
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading' || change.url) {
    void enqueue(async () => {
      await clearTab(tabId);
      if (change.url) await clearBot(tabId, change.url);
    });
  }
});
