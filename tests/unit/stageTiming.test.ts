import { expect, it } from "vitest";
import { stageClock, remainingSeconds } from "@/utils/stageTiming";

it("estimates only the current stage from observed movement and expires stalled estimates", () => {
  const clock = stageClock();
  expect(clock.sample("extract", 0, 0)).toBeNull();
  expect(clock.sample("extract", 0.01, 500)).toBeNull();
  const estimate = clock.sample("extract", 0.25, 10000);
  expect(remainingSeconds(estimate, 10000)).toBe(30);
  expect(remainingSeconds(estimate, 15000)).toBe(25);
  expect(remainingSeconds(estimate, 120000)).toBeNull();
  expect(clock.sample("speech", 0.1, 12000)).toBeNull();
  expect(clock.sample("speech", 0.3, 22000)).not.toBeNull();
  expect(clock.sample("speech", 0, 23000)).toBeNull();
  expect(clock.sample("speech", 1, 25000)).toBeNull();
  expect(clock.sample("summary", -1, 26000)).toBeNull();
});
