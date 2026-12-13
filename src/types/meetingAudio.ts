export interface MeetingDevices {
  inputs: string[];
  system: boolean;
  default_mic?: string | null;
}

export interface MeetingAudioChoice {
  microphone?: string;
  source?: string;
}

export function selectMeetingAudio(devices: MeetingDevices, saved: MeetingAudioChoice) {
  const microphone = saved.microphone && devices.inputs.includes(saved.microphone) ? saved.microphone : '';
  const inputs = devices.inputs.filter(name => name !== (microphone || devices.default_mic));
  const sources = ['', ...inputs.map(name => `input:${name}`)];
  if (devices.system) sources.push('default-output');

  const suggested = inputs.find(name => /^(?:BoomAudio|BlackHole(?: [0-9]+ch)?|Loopback Audio)$/i.test(name));
  const source = saved.source !== undefined && sources.includes(saved.source)
    ? saved.source
    : devices.system ? 'default-output' : suggested ? `input:${suggested}` : undefined;
  return { microphone, source };
}
