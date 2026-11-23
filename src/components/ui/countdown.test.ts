import { createCountdown } from './countdown';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('calls onDone once the time has run', () => {
  const done = jest.fn();
  createCountdown(5000, done).run();
  jest.advanceTimersByTime(4999);
  expect(done).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(done).toHaveBeenCalledTimes(1);
});

it('does not count while held, and carries on from where it was', () => {
  const done = jest.fn();
  const c = createCountdown(5000, done);
  c.run();
  jest.advanceTimersByTime(2000);
  c.hold();
  expect(c.remaining()).toBe(3000);
  jest.advanceTimersByTime(60_000);
  expect(done).not.toHaveBeenCalled();
  c.run();
  jest.advanceTimersByTime(2999);
  expect(done).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(done).toHaveBeenCalledTimes(1);
});

it('ignores a second run while running, and never runs again once stopped', () => {
  const done = jest.fn();
  const c = createCountdown(5000, done);
  c.run();
  jest.advanceTimersByTime(1000);
  c.run();
  jest.advanceTimersByTime(4000);
  expect(done).toHaveBeenCalledTimes(1);
  const s = createCountdown(5000, done);
  s.stop();
  s.run();
  jest.advanceTimersByTime(10_000);
  expect(done).toHaveBeenCalledTimes(1);
});
