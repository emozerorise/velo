import { expect, it } from 'vitest';
import { selectMeetingAudio } from '@/types/meetingAudio';

it('suggests a known loopback on macOS without mistaking a microphone or Teams for Meet output', () => {
  expect(selectMeetingAudio({
    inputs: ['MacBook Pro Microphone', 'Microsoft Teams Audio', 'BoomAudio'],
    default_mic: 'MacBook Pro Microphone',
    system: false,
  }, {})).toEqual({ microphone: '', source: 'input:BoomAudio' });
  expect(selectMeetingAudio({
    inputs: ['MacBook Pro Microphone', 'Microsoft Teams Audio'],
    default_mic: 'MacBook Pro Microphone',
    system: false,
  }, {}).source).toBeUndefined();
});

it('preserves a valid saved choice, rejects matching mic and loopback, and defaults to Windows output', () => {
  const devices = { inputs: ['Studio Mic', 'BlackHole 2ch'], default_mic: 'Studio Mic', system: true };
  expect(selectMeetingAudio(devices, {})).toEqual({ microphone: '', source: 'default-output' });
  expect(selectMeetingAudio(devices, { microphone: 'Studio Mic', source: '' })).toEqual({ microphone: 'Studio Mic', source: '' });
  expect(selectMeetingAudio(devices, { microphone: 'BlackHole 2ch', source: 'input:BlackHole 2ch' }).source).toBe('default-output');
  expect(selectMeetingAudio(devices, { microphone: 'Missing Mic', source: 'input:Missing Output' })).toEqual({ microphone: '', source: 'default-output' });
});
