import {
  BACKGROUND_KEEPALIVE_MS,
  BACKGROUND_MIN_INTERVAL_MS,
  BACKGROUND_MOVE_M,
  backgroundFix,
  shouldRunInBackground,
  BACKGROUND_RETRY_MS,
  shouldSendBackground,
  type BackgroundInputs,
} from './decide';

const RUN: BackgroundInputs = {
  signedIn: true,
  accountId: 'acct-1',
  missionId: 'm-1',
  role: 'member',
  running: true,
  liveAvailable: true,
  sharingOn: true,
  permission: 'always',
  mapOpen: true,
};

describe('shouldRunInBackground', () => {
  it('runs for a member or the owner of a running mission, sharing on, Always, the map open (app in front or not)', () => {
    expect(shouldRunInBackground(RUN)).toBe(true);
    expect(shouldRunInBackground({ ...RUN, role: 'owner' })).toBe(true);
  });

  it.each<[string, Partial<BackgroundInputs>]>([
    ['signed out', { signedIn: false }],
    ['no account id (sign-out, account switch in progress)', { accountId: null }],
    ['no mission open', { missionId: null }],
    ['a local mission', { role: 'local' }],
    ['the role not read yet', { role: null }],
    ['the mission not running (stopped)', { running: false }],
    ['live locations unavailable (off on the server, a file that does not sync)', { liveAvailable: false }],
    ["the mission's switch off", { sharingOn: false }],
    ['permission only while in use', { permission: 'whenInUse' }],
    ['permission denied', { permission: 'denied' }],
    ['the map closed, or another mission opened over it', { mapOpen: false }],
  ])('stops when %s', (_name, change) => {
    expect(shouldRunInBackground({ ...RUN, ...change })).toBe(false);
  });
});

describe('shouldSendBackground', () => {
  const at = { lat: 45, lon: -75 };
  // About 1.1 m per 0.00001 degree of latitude.
  const north = (m: number) => ({ lat: 45 + m / 111_132, lon: -75 });
  const T = 1_700_000_000_000;

  it('sends the first fix', () => {
    expect(shouldSendBackground(null, at, T)).toBe(true);
  });

  it('sends once moved 15 m since the last send', () => {
    const last = { ...at, sentAtMs: T };
    expect(BACKGROUND_MOVE_M).toBe(15);
    expect(shouldSendBackground(last, north(14), T + 5000)).toBe(false);
    expect(shouldSendBackground(last, north(15.5), T + 5000)).toBe(true);
  });

  it('sends a keepalive 45 s after the last send while still', () => {
    const last = { ...at, sentAtMs: T };
    expect(BACKGROUND_KEEPALIVE_MS).toBe(45_000);
    expect(shouldSendBackground(last, at, T + 44_999)).toBe(false);
    expect(shouldSendBackground(last, at, T + 45_000)).toBe(true);
  });

  it('never sends within 2 s of the last send, however far it moved (the server takes one a second)', () => {
    const last = { ...at, sentAtMs: T };
    expect(shouldSendBackground(last, north(100), T + BACKGROUND_MIN_INTERVAL_MS - 1)).toBe(false);
    expect(shouldSendBackground(last, north(100), T + BACKGROUND_MIN_INTERVAL_MS)).toBe(true);
  });

  it('waits 15 s after a failed attempt, whatever moved or how long since the last send', () => {
    expect(BACKGROUND_RETRY_MS).toBe(15_000);
    expect(shouldSendBackground(null, at, T + 14_999, T)).toBe(false);
    expect(shouldSendBackground(null, at, T + 15_000, T)).toBe(true);
    const last = { ...at, sentAtMs: T - 60_000 };
    expect(shouldSendBackground(last, north(100), T + 14_999, T)).toBe(false);
    expect(shouldSendBackground(last, north(100), T + 15_000, T)).toBe(true);
  });
});

describe('backgroundFix', () => {
  const location = (coords: Partial<{ heading: number | null; speed: number | null; accuracy: number | null }>, timestamp = 1_700_000_000_123.6) => ({
    timestamp,
    coords: { latitude: 45, longitude: -75, altitude: null, altitudeAccuracy: null, accuracy: 6, heading: 90, speed: 2, ...coords },
  });

  it('takes the position, accuracy and fix time (whole ms)', () => {
    expect(backgroundFix(location({}))).toEqual({ lat: 45, lon: -75, heading: 90, accuracy: 6, at: 1_700_000_000_124 });
  });

  it('sends the heading only when moving faster than 0.5 m/s', () => {
    expect(backgroundFix(location({ speed: 0.6 })).heading).toBe(90);
    expect(backgroundFix(location({ speed: 0.5 })).heading).toBeNull();
    expect(backgroundFix(location({ speed: null })).heading).toBeNull();
  });

  it('sends no heading when the device has none (null, or iOS -1), and normalizes 360', () => {
    expect(backgroundFix(location({ heading: null })).heading).toBeNull();
    expect(backgroundFix(location({ heading: -1 })).heading).toBeNull();
    expect(backgroundFix(location({ heading: 360 })).heading).toBe(0);
  });

  it('sends 0 accuracy when the device reports none', () => {
    expect(backgroundFix(location({ accuracy: null })).accuracy).toBe(0);
  });
});
