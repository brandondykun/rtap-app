import Storage from 'expo-sqlite/kv-store';

import { useLocationSharing } from './location-sharing';

const T1 = '2026-12-01T10:00:00.000000Z';
const T2 = '2026-12-01T11:00:00.000000Z';

beforeEach(() => {
  useLocationSharing.setState({ byMission: {}, legacyOffBefore: null, liveClearPending: [], askedForAlways: false, stopNoticePending: [] });
});
afterEach(() => jest.restoreAllMocks());

describe('location sharing store', () => {
  it('is on by default', () => {
    expect(useLocationSharing.getState().sharingOn('m1', 1000)).toBe(true);
  });

  it('legacy off applies only to missions created before the migration', () => {
    useLocationSharing.setState({ legacyOffBefore: 5000 });
    const s = useLocationSharing.getState();
    expect(s.sharingOn('old', 4999)).toBe(false);
    expect(s.sharingOn('new', 5000)).toBe(true);
    s.setMissionSharing('old', true, null);
    expect(useLocationSharing.getState().sharingOn('old', 4999)).toBe(true);
  });

  it('noteStop leaves a legacy-off mission off without a notice, but still records the stop', () => {
    useLocationSharing.setState({ legacyOffBefore: 5000 });
    expect(useLocationSharing.getState().noteStop('old', T1, 4999)).toBe(false);
    expect(useLocationSharing.getState().sharingOn('old', 4999)).toBe(false);
    expect(useLocationSharing.getState().byMission.old.lastStop).toBe(T1);
    expect(useLocationSharing.getState().noteStop('new', T1, 5000)).toBe(true);
    expect(useLocationSharing.getState().byMission.new.lastStop).toBe(T1);
  });

  it('noteStop turns sharing off once and returns true once', () => {
    const s = useLocationSharing.getState();
    expect(s.noteStop('m1', T1, 0)).toBe(true);
    expect(useLocationSharing.getState().sharingOn('m1', 0)).toBe(false);
    expect(useLocationSharing.getState().noteStop('m1', T1, 0)).toBe(false);
    expect(useLocationSharing.getState().byMission.m1.lastStop).toBe(T1);
  });

  it('turning on after a stop acknowledges it, whatever the device clock says', () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2025-01-01T00:00:00Z'));
    useLocationSharing.getState().noteStop('m1', T1, 0);
    useLocationSharing.getState().setMissionSharing('m1', true, null);
    expect(useLocationSharing.getState().byMission.m1.ackStop).toBe(T1);
    expect(useLocationSharing.getState().noteStop('m1', T1, 0)).toBe(false);
    expect(useLocationSharing.getState().sharingOn('m1', 0)).toBe(true);
  });

  it('a newer stop turns it off again', () => {
    useLocationSharing.getState().noteStop('m1', T1, 0);
    useLocationSharing.getState().setMissionSharing('m1', true, null);
    expect(useLocationSharing.getState().noteStop('m1', T2, 0)).toBe(true);
    expect(useLocationSharing.getState().sharingOn('m1', 0)).toBe(false);
    expect(useLocationSharing.getState().byMission.m1.ackStop).toBe(T1);
  });

  it('an older stop does not replace the newest one seen', () => {
    useLocationSharing.getState().noteStop('m1', T2, 0);
    useLocationSharing.getState().noteStop('m1', T1, 0);
    expect(useLocationSharing.getState().byMission.m1.lastStop).toBe(T2);
  });

  it('turning on records the latest of the known stop, last stop and ack', () => {
    useLocationSharing.getState().setMissionSharing('m1', true, T1);
    expect(useLocationSharing.getState().byMission.m1.ackStop).toBe(T1);
    useLocationSharing.getState().setMissionSharing('m1', true, null);
    expect(useLocationSharing.getState().byMission.m1.ackStop).toBe(T1);
    useLocationSharing.getState().setMissionSharing('m1', true, T2);
    expect(useLocationSharing.getState().byMission.m1.ackStop).toBe(T2);
  });

  it('noteStop while already off just remembers the time', () => {
    useLocationSharing.getState().setMissionSharing('m1', false, null);
    expect(useLocationSharing.getState().noteStop('m1', T1, 0)).toBe(false);
    expect(useLocationSharing.getState().byMission.m1.lastStop).toBe(T1);
  });

  it('a member who joined after the stop: acknowledged silently, the switch stays on', () => {
    const joinedMs = Date.parse(T1) + 60_000;
    expect(useLocationSharing.getState().noteStop('m1', T1, 0, joinedMs)).toBe(false);
    expect(useLocationSharing.getState().sharingOn('m1', 0)).toBe(true);
    expect(useLocationSharing.getState().byMission.m1).toEqual({ on: true, ackStop: T1, lastStop: T1 });
    // A later stop still turns it off.
    expect(useLocationSharing.getState().noteStop('m1', T2, 0, joinedMs)).toBe(true);
    expect(useLocationSharing.getState().sharingOn('m1', 0)).toBe(false);
  });

  it('a member who joined before the stop: turned off as before', () => {
    expect(useLocationSharing.getState().noteStop('m1', T1, 0, Date.parse(T1) - 1)).toBe(true);
    expect(useLocationSharing.getState().sharingOn('m1', 0)).toBe(false);
  });

  it('joined after the stop with the switch already off: it stays off', () => {
    useLocationSharing.getState().setMissionSharing('m1', false, null);
    expect(useLocationSharing.getState().noteStop('m1', T1, 0, Date.parse(T2))).toBe(false);
    expect(useLocationSharing.getState().byMission.m1).toEqual({ on: false, ackStop: T1, lastStop: T1 });
  });

  it('keeps the missions whose stop notice is still to be seen, each once, until taken', () => {
    const s = useLocationSharing.getState();
    s.addStopNotice('a');
    s.addStopNotice('b');
    s.addStopNotice('a');
    expect(useLocationSharing.getState().stopNoticePending).toEqual(['a', 'b']);
    expect(JSON.parse(Storage.getItemSync('location-sharing') ?? '{}').state.stopNoticePending).toEqual(['a', 'b']);
    expect(useLocationSharing.getState().takeStopNotices()).toEqual(['a', 'b']);
    expect(useLocationSharing.getState().stopNoticePending).toEqual([]);
    expect(useLocationSharing.getState().takeStopNotices()).toEqual([]);
  });

  it('keeps a list of missions whose position is still owed a clear, each once, and persists it', () => {
    const s = useLocationSharing.getState();
    s.addClearPending('a');
    s.addClearPending('b');
    s.addClearPending('a');
    expect(useLocationSharing.getState().liveClearPending).toEqual(['a', 'b']);
    expect(JSON.parse(Storage.getItemSync('location-sharing') ?? '{}').state.liveClearPending).toEqual(['a', 'b']);
    useLocationSharing.getState().removeClearPending('a');
    expect(useLocationSharing.getState().liveClearPending).toEqual(['b']);
  });

  it('remembers, on this device, that it asked for Always (asked once)', () => {
    expect(useLocationSharing.getState().askedForAlways).toBe(false);
    useLocationSharing.getState().noteAskedForAlways();
    expect(useLocationSharing.getState().askedForAlways).toBe(true);
    expect(JSON.parse(Storage.getItemSync('location-sharing') ?? '{}').state.askedForAlways).toBe(true);
  });

  it('persists under its own key', () => {
    useLocationSharing.getState().noteStop('m1', T1, 0);
    expect(JSON.parse(Storage.getItemSync('location-sharing') ?? '{}').state.byMission.m1.lastStop).toBe(T1);
  });
});

describe('migration from the old setting', () => {
  const load = () => {
    let store!: typeof useLocationSharing;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      store = require('./location-sharing').useLocationSharing;
    });
    return store;
  };
  beforeEach(() => {
    Storage.removeItemSync('location-sharing');
    Storage.removeItemSync('settings');
  });

  it('records the time when the old setting was off, once', () => {
    Storage.setItemSync('settings', JSON.stringify({ state: { shareLocation: false }, version: 1 }));
    jest.spyOn(Date, 'now').mockReturnValue(7000);
    expect(load().getState().legacyOffBefore).toBe(7000);
    jest.spyOn(Date, 'now').mockReturnValue(9000);
    expect(load().getState().legacyOffBefore).toBe(7000);
  });

  it('leaves it null when the old setting was on or absent', () => {
    expect(load().getState().legacyOffBefore).toBeNull();
    Storage.removeItemSync('location-sharing');
    Storage.setItemSync('settings', JSON.stringify({ state: { shareLocation: true }, version: 1 }));
    expect(load().getState().legacyOffBefore).toBeNull();
  });

  it('ignores invalid persisted values', () => {
    Storage.setItemSync(
      'location-sharing',
      JSON.stringify({
        state: { byMission: { a: { on: 'x', ackStop: 5, lastStop: T1 }, b: 3 }, legacyOffBefore: 'z', liveClearPending: ['m1', 4, 'm1', 'm2'], stopNoticePending: ['m3', 7, 'm3'] },
        version: 1,
      }),
    );
    const s = load().getState();
    expect(s.legacyOffBefore).toBeNull();
    expect(s.byMission.a).toEqual({ on: true, ackStop: null, lastStop: T1 });
    expect(s.byMission.b).toBeUndefined();
    expect(s.liveClearPending).toEqual(['m1', 'm2']);
    expect(s.askedForAlways).toBe(false);
    expect(s.stopNoticePending).toEqual(['m3']);
  });
});
