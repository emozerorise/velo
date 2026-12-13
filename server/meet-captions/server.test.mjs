import { expect, it, vi } from 'vitest';
import { createMeetServer, meetingUrl } from './server.mjs';

it('opens only canonical Meet room URLs', () => {
  expect(meetingUrl('abc-defg-hij')).toBe('https://meet.google.com/abc-defg-hij');
  expect(meetingUrl('https://meet.google.com/abc-defg-hij?authuser=2')).toBe('https://meet.google.com/abc-defg-hij');
  expect(meetingUrl('https://meet.google.com.example.com/abc-defg-hij')).toBeNull();
  expect(meetingUrl('https://attacker@meet.google.com/abc-defg-hij')).toBeNull();
});

it('returns caption-only rows in speaker order after the bot leaves', async () => {
  const sequence = [
    { inCall: false, rows: [] },
    { inCall: true, rows: [{ id: '1', speaker: 'Ann', text: 'Propo' }] },
    { inCall: true, rows: [{ id: '1', speaker: 'Ann', text: 'Proposed Monday' }, { id: '2', speaker: 'กานต์', text: 'Agreed' }] },
    { inCall: false, rows: [] },
  ];
  const close = vi.fn(async () => {});
  const openRoom = vi.fn(async () => ({ read: async () => sequence.shift() ?? { inCall: false, rows: [] }, close }));
  const server = createMeetServer({ openRoom, token: 'test', interval: 10 });
  function request(method, url, { auth = true, body = '' } = {}) {
    return new Promise(resolve => {
      server.emit('request', {
        method, url, headers: auth ? { authorization: 'Bearer test' } : {},
        async *[Symbol.asyncIterator]() { yield body; },
      }, {
        writeHead(status) { this.status = status; },
        end(payload) { resolve({ status: this.status, ...JSON.parse(payload) }); },
      });
    });
  }
  const body = JSON.stringify({ url: 'abc-defg-hij' });
  expect((await request('POST', '/jobs', { auth: false, body })).status).toBe(401);
  const created = await request('POST', '/jobs', { body });
  expect(created.status).toBe(201);
  await vi.waitFor(async () => {
    const result = await request('GET', `/jobs/${created.id}`);
    expect(result.phase).toBe('ready');
    expect(result.rows.map(({ speaker, text }) => [speaker, text])).toEqual([
      ['Ann', 'Proposed Monday'], ['กานต์', 'Agreed'],
    ]);
  });
  expect(close).toHaveBeenCalledTimes(1);
});

it('returns Thai text and timing from a live audio job without returning PCM', async () => {
  const pcm = Buffer.from(Int16Array.from({ length: 4096 }, () => 2000).buffer).toString('base64');
  const close = vi.fn(async () => {});
  const frames = [0, 0.256, 0.512].map(t => ({ stream: 'received', t, pcm, speaker: 'กานต์' }));
  const read = vi.fn()
    .mockResolvedValueOnce({ inCall: true, tracks: 1, frames })
    .mockResolvedValue({ inCall: false, tracks: 1, frames: [] });
  const openRoom = vi.fn(async () => ({ read, close }));
  const transcribe = vi.fn(async wav => {
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    return 'ตกลงส่งรายงานวันจันทร์';
  });
  const server = createMeetServer({ openRoom, transcribe, interval: 10 });
  const request = (method, url, body = '') => new Promise(resolve => {
    server.emit('request', {
      method, url, headers: {},
      async *[Symbol.asyncIterator]() { yield body; },
    }, {
      writeHead(status) { this.status = status; },
      end(payload) { resolve({ status: this.status, ...JSON.parse(payload) }); },
    });
  });
  const created = await request('POST', '/jobs', JSON.stringify({ url: 'abc-defg-hij', mode: 'audio' }));
  expect(openRoom).toHaveBeenCalledWith('https://meet.google.com/abc-defg-hij', 'audio');
  await vi.waitFor(async () => {
    const result = await request('GET', `/jobs/${created.id}`);
    expect(result.phase).toBe('ready');
    expect(result.rows).toEqual([{ id: '1', speaker: 'กานต์', text: 'ตกลงส่งรายงานวันจันทร์', start: 0, end: 0.768 }]);
    expect(JSON.stringify(result)).not.toContain(pcm);
  });
  expect(close).toHaveBeenCalledTimes(1);
});
