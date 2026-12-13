// Chrome can finish script injection while the observer waits for its mode.
void (async () => {
  const lifecycle = '__veloMeetCaptionsStop';
  globalThis[lifecycle]?.();
  const session = await chrome.runtime.sendMessage({ type: 'mode' });
  if (!session?.ok) return;
  const namesOnly = session.mode === 'names';
  const { captionRegions, readCaptionRows, makeCaptionTracker } = await import(chrome.runtime.getURL('captions.js'));
  const tracker = makeCaptionTracker();
  const reportedNames = new Set();
  let timer;
  let stopped = false;
  let sending = false;
  const pending = new Map();
  const observer = new MutationObserver(schedule);
  function stop() {
    stopped = true;
    clearTimeout(timer);
    observer.disconnect();
    pending.clear();
    chrome.runtime.onMessage.removeListener(receive);
    window.removeEventListener('pagehide', stop);
    delete globalThis[lifecycle];
  }
  function receive(message) {
    if (message.type === 'velo:stop') stop();
  }
  function schedule() {
    if (!stopped && !timer) timer = setTimeout(flush, 250);
  }
  async function flush() {
    timer = undefined;
    if (stopped) return;
    for (const update of tracker.observe(readCaptionRows(captionRegions(document)))) {
      if (namesOnly) {
        if (!reportedNames.has(update.speaker)) pending.set(update.speaker, update.speaker);
        continue;
      }
      if (pending.size >= 40) pending.delete(pending.keys().next().value);
      pending.set(update.id, update);
    }
    if (sending || !pending.size) return;
    const batch = [...pending.entries()].slice(0, 12);
    for (const [key] of batch) {
      pending.delete(key);
      if (namesOnly) reportedNames.add(key);
    }
    const payload = batch.map(([, value]) => value);
    sending = true;
    try {
      const answer = await chrome.runtime.sendMessage(namesOnly
        ? { type: 'speaker-names', names: payload }
        : { type: 'captions', captions: payload });
      if (!answer?.ok) stop();
    } catch {
      stop();
    } finally {
      sending = false;
      if (pending.size) schedule();
    }
  }
  globalThis[lifecycle] = stop;
  chrome.runtime.onMessage.addListener(receive);
  window.addEventListener('pagehide', stop, { once: true });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  // Start from an empty baseline. Captions already on screen belong to the
  // conversation before pairing and cannot be dated reliably.
  tracker.observe(readCaptionRows(captionRegions(document)));
})().catch(() => {});
