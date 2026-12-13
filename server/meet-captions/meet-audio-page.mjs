// Serialized into the dedicated Meet tab before joining. Only received tracks are tapped.
export function prepareMeetAudio(room, virtual = false) {
  if (window.top !== window || location.origin !== 'https://meet.google.com' ||
      location.pathname !== room || !window.RTCPeerConnection || window.__veloReadMeetAudio) return;
  const received = new Map();
  const frames = [];
  let context;
  let enabled = false;
  let callStarted;
  let lastSample = -Infinity;
  let lastDrain = -Infinity;
  let speaker = null;

  function connected() {
    return [...document.querySelectorAll('button[aria-label]')].some(button =>
      /^(Leave call|ออกจากสาย|ออกจากการโทร)$/i.test(button.getAttribute('aria-label')) && button.getClientRects().length);
  }

  function displaySpeaker() {
    const speaking = new Set();
    const openMics = new Set();
    const muted = new Set();
    for (const tile of document.querySelectorAll('[data-participant-id]')) {
      if (!tile.getClientRects().length) continue;
      const name = tile.querySelector('.zWGUib, [data-participant-name]')?.textContent.trim();
      if (!name || name.length > 80 || name === 'Velo Caption Bot') continue;
      const status = [...tile.querySelectorAll('[aria-label]')].map(node => node.getAttribute('aria-label'));
      if (status.some(label => /^(microphone is off|microphone muted|ปิดไมโครโฟน|ปิดไมค์)$/i.test(label))) {
        muted.add(name);
        continue;
      }
      openMics.add(name);
      const signal = tile.matches('[data-is-speaking="true"], [data-speaking="true"]') ||
        tile.querySelector('[data-is-speaking="true"], [data-speaking="true"], [aria-label="Speaking"], [aria-label="กำลังพูด"]');
      if (signal) speaking.add(name);
    }
    if (speaking.size === 1) return [...speaking][0];
    return !speaking.size && openMics.size === 1 && muted.size ? [...openMics][0] : null;
  }

  if (virtual) {
    window.__veloReadMeetAudio = () => {
      const inCall = location.origin === 'https://meet.google.com' && location.pathname === room && connected();
      return { inCall, speaker: inCall ? displaySpeaker() : null };
    };
    return;
  }

  function attach(track) {
    if (track.kind !== 'audio' || received.has(track.id)) return;
    received.set(track.id, { track });
    track.addEventListener('ended', () => {
      const entry = received.get(track.id);
      entry?.input?.disconnect();
      entry?.processor?.disconnect();
      if (entry?.playout) {
        entry.playout.pause();
        entry.playout.srcObject = null;
      }
      received.delete(track.id);
    }, { once: true });
  }

  function connect(entry) {
    if (entry.processor || entry.track.readyState !== 'live') return;
    const stream = new MediaStream([entry.track]);
    // Chromium can return silence for a received WebRTC track when no
    // media element is driving its decoder.
    const playout = new Audio();
    playout.muted = true;
    playout.srcObject = stream;
    void playout.play().catch(() => {});
    const input = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = event => {
      if (!enabled) return;
      const now = performance.now();
      if (now - lastDrain > 3000) {
        frames.length = 0;
        enabled = false;
        return;
      }
      if (now - lastSample > 100) {
        speaker = displaySpeaker();
        lastSample = now;
      }
      const samples = event.inputBuffer.getChannelData(0);
      const buffer = new Uint8Array(samples.length * 2);
      const view = new DataView(buffer.buffer);
      for (let i = 0; i < samples.length; i++) {
        view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
      }
      // The scheduler drains these frames each poll. This hard cap bounds
      // the browser's queue even if its localhost connection stops.
      if (frames.length < 128) frames.push({
        stream: entry.track.id, speaker, t: Math.max(0, (now - callStarted) / 1000 - samples.length / context.sampleRate),
        pcm: btoa(String.fromCharCode(...buffer)),
      });
    };
    input.connect(processor);
    processor.connect(context.destination); // The output buffer remains silent.
    Object.assign(entry, { input, processor, playout });
  }

  const WatchPeerConnection = new Proxy(window.RTCPeerConnection, {
    construct(Constructor, args, target) {
      const peer = Reflect.construct(Constructor, args, target);
      peer.addEventListener('track', event => attach(event.track));
      return peer;
    },
  });
  window.RTCPeerConnection = WatchPeerConnection;

  window.__veloReadMeetAudio = () => {
    const inCall = connected();
    lastDrain = performance.now();
    if (inCall && !callStarted) callStarted = performance.now();
    enabled = inCall;
    if (enabled) {
      // Meet may have established its peer before the capture hook was ready.
      // The guest has microphone access denied. Read tracks rendered as remote audio.
      for (const element of document.querySelectorAll('audio')) {
        if (element.paused || !(element.srcObject instanceof MediaStream)) continue;
        for (const track of element.srcObject.getAudioTracks()) attach(track);
      }
    }
    if (enabled && received.size) {
      context ??= new AudioContext({ sampleRate: 16000 });
      if (context.state === 'suspended') void context.resume().catch(() => {});
      for (const entry of received.values()) connect(entry);
    }
    return { inCall, frames: frames.splice(0), tracks: received.size, audioState: context?.state ?? 'waiting' };
  };
}
