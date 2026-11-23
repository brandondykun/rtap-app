/**
 * A countdown that can be held and carried on: `run` starts or resumes it, `hold` stops the clock where it is, `stop`
 * ends it for good. `onDone` is called once, when the time runs out.
 */
export type Countdown = { run: () => void; hold: () => void; stop: () => void; remaining: () => number };

export function createCountdown(durationMs: number, onDone: () => void): Countdown {
  let left = durationMs;
  let startedAt: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return {
    run: () => {
      if (stopped || startedAt !== null) return;
      startedAt = Date.now();
      timer = setTimeout(() => {
        timer = null;
        startedAt = null;
        left = 0;
        stopped = true;
        onDone();
      }, left);
    },
    hold: () => {
      if (startedAt === null) return;
      clear();
      left = Math.max(0, left - (Date.now() - startedAt));
      startedAt = null;
    },
    stop: () => {
      stopped = true;
      clear();
    },
    remaining: () => (startedAt === null ? left : Math.max(0, left - (Date.now() - startedAt))),
  };
}
