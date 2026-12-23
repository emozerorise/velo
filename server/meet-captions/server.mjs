import { edgeSession } from './edge.mjs';
import { createServer } from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { startMonitor } from './virtual.mjs';
import { openChromeRoom } from './chrome.mjs';
import { createAudioTurns, whisperThai } from './audio.mjs';

const origin = 'https://meet.google.com';
const code = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i;

export function meetingUrl(input) {
  if (typeof input !== 'string') return null;
  const address = input.trim();
  if (code.test(address)) return `${origin}/${address.toLowerCase()}`;
  try {
    const url = new URL(address);
    if (url.origin === origin && !url.username && !url.password && code.test(url.pathname.slice(1))) {
      return `${origin}${url.pathname.toLowerCase()}`;
    }
  } catch {
    // Invalid input never reaches Chrome.
  }
  return null;
}

async function readBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 32768) throw new Error('invalid_request');
  }
  return JSON.parse(body);
}

function allowed(token, header) {
  if (!token) return true;
  const expected = Buffer.from(`Bearer ${token}`);
  const supplied = Buffer.from(header ?? '');
  return supplied.length === expected.length && timingSafeEqual(expected, supplied);
}

export function createMeetServer({
  openRoom = openChromeRoom, token = '', interval = 750, transcribe, monitor, openEdge,
} = {}) {
  const jobs = new Map();
  let active = false;

  async function run(job, url, session) {
    const rows = new Map();
    const audio = job.mode === 'audio' ? createAudioTurns(session?.transcribe ?? transcribe, row => {
      rows.set(row.id, row);
      job.count = rows.size;
    }) : null;
    let tab;
    let device;
    let joinedAt;
    let absent = 0;
    try {
      tab = await openRoom(url, job.mode);
      const deadline = Date.now() + 6 * 60 * 60 * 1000;
      const admissionDeadline = Date.now() + 10 * 60 * 1000;
      while (!job.stop && Date.now() < deadline) {
        const snapshot = await tab.read();
        if (audio && monitor) {
          if (snapshot.inCall && !device) device = monitor(snapshot.speaker);
          snapshot.frames = device && snapshot.inCall ? device.read(snapshot.speaker) : [];
          if (device && !snapshot.inCall) {
            device.close();
            device = undefined;
          }
          snapshot.tracks = device ? 1 : 0;
        }
        if (audio && snapshot.tracks !== undefined) {
          job.tracks = snapshot.tracks;
          job.audioFrames = (job.audioFrames ?? 0) + (snapshot.frames?.length ?? 0);
        }
        if (snapshot.inCall) {
          joinedAt ??= Date.now();
          job.phase = 'listening';
          absent = 0;
        } else if (joinedAt && ++absent >= 2) {
          break;
        } else if (!joinedAt && Date.now() > admissionDeadline) {
          throw new Error('admission_timeout');
        }
        if (audio) {
          if (joinedAt) {
            job.voicedFrames = (job.voicedFrames ?? 0) + audio.ingest(snapshot.frames ?? []);
          }
        } else if (snapshot.inCall) {
          const at = (Date.now() - joinedAt) / 1000;
          for (const { id, speaker, text } of snapshot.rows) {
            const start = rows.get(id)?.start ?? at;
            rows.set(id, { speaker, text, start, end: Math.max(start + 0.25, at) });
          }
          job.count = rows.size;
        }
        if (rows.size > 4000) throw new Error('caption_limit');
        await pause(audio && monitor ? 100 : interval);
      }
    } catch (error) {
      job.error = ['virtual_device', 'admission_timeout', 'caption_limit', 'audio_overloaded', 'thai_transcription'].includes(error.message)
        ? error.message : 'browser_unavailable';
    } finally {
      if (device) {
        try {
          if (!job.error && job.stop !== 'cancel') {
            job.voicedFrames += audio.ingest(device.read(null, true));
          }
        } catch (error) {
          job.error = error.message;
        } finally {
          device.close();
        }
      }
      await tab?.close().catch(() => {});
      if (audio) {
        if (job.stop !== 'cancel') job.phase = 'processing';
        try {
          await audio.finish(job.stop === 'cancel');
        } catch (error) {
          job.error ??= error.message;
        }
      }
      session?.close();
      active = false;
      if (job.stop === 'cancel') {
        jobs.delete(job.id);
      } else if (job.error || !rows.size) {
        job.error ??= audio ? (job.voicedFrames ? 'no_thai_transcript' : 'no_live_audio') : 'no_captions';
        job.phase = 'failed';
      } else {
        job.rows = [...rows.values()].sort((left, right) => left.start - right.start);
        job.phase = 'ready';
      }
      if (jobs.has(job.id)) {
        const expiry = setTimeout(() => jobs.delete(job.id), 60 * 60 * 1000);
        expiry.unref();
      }
    }
  }

  return createServer(async (request, response) => {
    function reply(status, payload) {
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(payload));
    }
    if (!allowed(token, request.headers.authorization)) return reply(401, { error: 'unauthorized' });
    if (request.method === 'POST' && request.url === '/jobs') {
      let url;
      let mode;
      let asr;
      try {
        const body = await readBody(request);
        url = meetingUrl(body.url);
        mode = body.mode ?? 'captions';
        asr = body.asr;
      } catch { /* Invalid JSON. */ }
      if (!url) return reply(400, { error: 'invalid_meeting' });
      if (!['captions', 'audio'].includes(mode)) return reply(400, { error: 'invalid_mode' });
      const edge = mode === 'audio' && asr?.model === 'typhoon';
      if (mode === 'audio' && !(edge ? openEdge : transcribe)) return reply(503, { error: 'thai_model_unavailable' });
      if (active) return reply(409, { error: 'bot_busy' });
      const job = { id: randomUUID(), phase: 'waiting', count: 0, mode };
      let session;
      try {
        if(edge) session=openEdge(asr);
      } catch { return reply(503, { error: 'thai_model_unavailable' }); }
      active = true;
      jobs.set(job.id, job);
      void run(job, url, session);
      return reply(201, { id: job.id, mode });
    }
    const route = /^\/jobs\/([0-9a-f-]{36})(?:\/(finish|cancel))?$/.exec(request.url ?? '');
    const job = jobs.get(route?.[1]);
    if (!job) return reply(404, { error: 'job_not_found' });
    if (request.method === 'POST' && route[2]) {
      if (['waiting', 'listening'].includes(job.phase)) job.stop = route[2];
      return reply(200, { id: job.id });
    }
    if (request.method === 'GET' && !route[2]) {
      const { id, phase, count, rows, error, mode, tracks, audioFrames, voicedFrames } = job;
      return reply(200, { id, phase, count, rows, error, mode, tracks, audioFrames, voicedFrames });
    }
    return reply(405, { error: 'method_not_allowed' });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const token = process.env.VELO_MEET_BOT_TOKEN ?? '';
  const port = Number(process.env.VELO_MEET_BOT_PORT ?? 47819);
  const model = process.env.VELO_MEET_WHISPER_MODEL;
  const transcribe = model && whisperThai(model, process.env.VELO_MEET_WHISPER_CLI);
  const container = process.env.VELO_MEET_AUDIO_CONTAINER;
  const monitor = container ? speaker => startMonitor(container, speaker) : undefined;
  const binary = process.env.VELO_MEET_VELO_BIN;
  const edge = process.env.VELO_TYPHOON_MODEL;
  const openEdge = binary && edge ? options => edgeSession(binary,edge,options) : undefined;
  const server = createMeetServer({ token, transcribe, monitor, openEdge });
  server.listen(port, '127.0.0.1', () => console.log(`Meet caption server ready at 127.0.0.1:${port}`));
}
