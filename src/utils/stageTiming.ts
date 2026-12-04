export interface Estimate {
  at: number;
  seconds: number;
  staleAfter: number;
}

// Keep timing with the job so switching tabs does not restart the estimate.
export function stageClock() {
  let stage = "";
  let samples: { at: number; fraction: number }[] = [];
  let estimate: Estimate | null = null;
  return {
    sample(
      key: string,
      fraction: number,
      at = performance.now(),
    ): Estimate | null {
      const last = samples.at(-1);
      if (
        key !== stage ||
        !Number.isFinite(fraction) ||
        fraction < 0 ||
        fraction >= 1 ||
        (last && fraction < last.fraction)
      ) {
        stage = key;
        samples = [];
        estimate = null;
      }
      if (!(fraction >= 0 && fraction < 1)) return null;
      if (samples.at(-1)?.fraction === fraction) return estimate;
      samples.push({ at, fraction });
      while (samples.length > 2 && samples[1].at < at - 120_000)
        samples.shift();
      const first = samples[0];
      const elapsed = (at - first.at) / 1000;
      if (elapsed < 5 || fraction <= first.fraction) return null;
      estimate = {
        at,
        seconds: (elapsed * (1 - fraction)) / (fraction - first.fraction),
        staleAfter: Math.max(60, (3 * elapsed) / (samples.length - 1)),
      };
      return estimate;
    },
  };
}

export function remainingSeconds(estimate: Estimate | null, now: number) {
  if (!estimate) return null;
  const age = Math.max(0, now - estimate.at) / 1000;
  if (age >= estimate.staleAfter || age >= estimate.seconds) return null;
  return Math.ceil(estimate.seconds - age);
}
