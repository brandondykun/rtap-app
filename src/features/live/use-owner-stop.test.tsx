import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import type { MissionRun } from '@/features/sharing/mission-run';
import type { MissionRole } from '@/features/sharing/roles';
import { useLocationSharing } from '@/stores/location-sharing';
import { useToast } from '@/stores/toast';

import { OWNER_STOP_DETAIL, OWNER_STOP_NOTICE } from './messages';
import { setSharing } from './sharing-switch';
import { noteOwnerStop, startStopNoticeFollowsApp, useOwnerStop } from './use-owner-stop';

const mockState: { role: MissionRole; run: MissionRun | null; joinedAt: string | null } = { role: 'member', run: null, joinedAt: null };
jest.mock('@/features/sharing/use-mission-access', () => ({
  useMissionAccess: () => ({ role: mockState.role, viewOnly: false, canInvite: false, known: true, joinedAt: mockState.joinedAt }),
}));
jest.mock('@/features/sharing/mission-run', () => ({
  ...jest.requireActual('@/features/sharing/mission-run'),
  useMissionRun: () => (mockState.run ? { run: mockState.run, state: 'running', now: 0 } : null),
}));

const MISSION = 'm-1';
const CREATED = Date.parse('2026-12-01T09:00:00Z');
const STOP_1 = Date.parse('2026-12-01T10:00:00.123Z');
const STOP_2 = Date.parse('2026-12-01T11:00:00Z');
const run = (locationStoppedAt: number | null): MissionRun => ({ startedAt: CREATED, endedAt: null, runsUntil: null, locationStoppedAt, createdAt: CREATED });

const render = () => renderHook(() => useOwnerStop(MISSION));

const setAppState = (state: AppStateStatus) => Object.defineProperty(AppState, 'currentState', { value: state, configurable: true, writable: true });

beforeEach(() => {
  useLocationSharing.setState({ byMission: {}, legacyOffBefore: null, liveClearPending: [], stopNoticePending: [] });
  useToast.setState({ toast: null });
  Object.assign(mockState, { role: 'member', run: null, joinedAt: null });
  setAppState('active');
});

describe('useOwnerStop', () => {
  it('a stop that synced while the app was closed: switch off and the notice on the next mount, once', async () => {
    mockState.run = run(STOP_1);
    const first = await render();
    expect(useLocationSharing.getState().sharingOn(MISSION, CREATED)).toBe(false);
    expect(useToast.getState().toast).toMatchObject({ kind: 'info', message: OWNER_STOP_NOTICE, detail: OWNER_STOP_DETAIL });
    // The stop time is kept exactly as the server stamps it (whole ms), so a later turn-on acknowledges it.
    expect(useLocationSharing.getState().byMission[MISSION].lastStop).toBe('2026-12-01T10:00:00.123Z');
    await first.unmount();
    useToast.setState({ toast: null });
    await render();
    expect(useToast.getState().toast).toBeNull();
  });

  it('the notice strings', () => {
    expect(OWNER_STOP_NOTICE).toBe('The mission owner stopped location sharing for everyone.');
    expect(OWNER_STOP_DETAIL).toBe("To share yours again, turn on Your location on this mission's Team screen.");
  });

  it('a stop already acknowledged (turned back on after it) leaves sharing on, with no notice', async () => {
    mockState.run = run(STOP_1);
    const hook = await render();
    useToast.setState({ toast: null });
    await act(async () => setSharing(MISSION, true));
    await hook.rerender({});
    await hook.unmount();
    await render();
    expect(useLocationSharing.getState().sharingOn(MISSION, CREATED)).toBe(true);
    expect(useLocationSharing.getState().byMission[MISSION].ackStop).toBe('2026-12-01T10:00:00.123Z');
    expect(useToast.getState().toast).toBeNull();
  });

  it('a newer stop syncing while open turns it off again with the notice', async () => {
    mockState.run = run(STOP_1);
    const hook = await render();
    await act(async () => setSharing(MISSION, true));
    useToast.setState({ toast: null });
    mockState.run = run(STOP_2);
    await hook.rerender({});
    expect(useLocationSharing.getState().sharingOn(MISSION, CREATED)).toBe(false);
    expect(useToast.getState().toast?.message).toBe(OWNER_STOP_NOTICE);
  });

  it('no stop, or the run not read yet: nothing changes', async () => {
    const hook = await render();
    mockState.run = run(null);
    await hook.rerender({});
    expect(useLocationSharing.getState().byMission).toEqual({});
    expect(useToast.getState().toast).toBeNull();
  });

  it("the owner's own device turns off too, without the member notice", async () => {
    mockState.role = 'owner';
    mockState.run = run(STOP_1);
    await render();
    expect(useLocationSharing.getState().sharingOn(MISSION, CREATED)).toBe(false);
    expect(useToast.getState().toast).toBeNull();
  });

  it('a member who joined after the stop: sharing stays on, no notice, and the stop is acknowledged for the next position', async () => {
    mockState.joinedAt = '2026-12-01T10:30:00.000000Z';
    mockState.run = run(STOP_1);
    await render();
    expect(useLocationSharing.getState().sharingOn(MISSION, CREATED)).toBe(true);
    expect(useToast.getState().toast).toBeNull();
    // What the live socket and the background task send as `ackStop`.
    expect(useLocationSharing.getState().byMission[MISSION].ackStop).toBe('2026-12-01T10:00:00.123Z');
  });

  it('a member who joined before the stop: off, with the notice once', async () => {
    mockState.joinedAt = '2026-12-01T09:30:00Z';
    mockState.run = run(STOP_1);
    const first = await render();
    expect(useLocationSharing.getState().sharingOn(MISSION, CREATED)).toBe(false);
    expect(useToast.getState().toast?.message).toBe(OWNER_STOP_NOTICE);
    await first.unmount();
    useToast.setState({ toast: null });
    await render();
    expect(useToast.getState().toast).toBeNull();
  });
});

describe('the stop notice on a device not in front', () => {
  let handler: ((state: AppStateStatus) => void) | null = null;
  let unfollow: () => void = () => {};
  beforeEach(() => {
    handler = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, h) => {
      handler = h as (state: AppStateStatus) => void;
      return { remove: () => void (handler = null) } as ReturnType<typeof AppState.addEventListener>;
    });
  });
  afterEach(() => {
    unfollow();
    jest.restoreAllMocks();
  });

  it('in front: shown at once, nothing kept for later', () => {
    noteOwnerStop(MISSION, '2026-12-01T10:00:00.123Z', CREATED, 'member');
    expect(useToast.getState().toast?.message).toBe(OWNER_STOP_NOTICE);
    expect(useLocationSharing.getState().stopNoticePending).toEqual([]);
  });

  it('locked (in the background): kept, then shown once the next time the app is in front', () => {
    unfollow = startStopNoticeFollowsApp();
    setAppState('background');
    noteOwnerStop(MISSION, '2026-12-01T10:00:00.123Z', CREATED, 'member');
    expect(useLocationSharing.getState().sharingOn(MISSION, CREATED)).toBe(false);
    expect(useToast.getState().toast).toBeNull();
    expect(useLocationSharing.getState().stopNoticePending).toEqual([MISSION]);
    setAppState('active');
    handler?.('active');
    expect(useToast.getState().toast).toMatchObject({ kind: 'info', message: OWNER_STOP_NOTICE, detail: OWNER_STOP_DETAIL });
    expect(useLocationSharing.getState().stopNoticePending).toEqual([]);
    useToast.setState({ toast: null });
    handler?.('background');
    handler?.('active');
    expect(useToast.getState().toast).toBeNull();
  });

  it('kept across a relaunch: shown when the app starts in front', () => {
    useLocationSharing.setState({ stopNoticePending: [MISSION] });
    unfollow = startStopNoticeFollowsApp();
    expect(useToast.getState().toast?.message).toBe(OWNER_STOP_NOTICE);
    expect(useLocationSharing.getState().stopNoticePending).toEqual([]);
  });

  it('nothing kept for the owner, who stopped it', () => {
    setAppState('background');
    noteOwnerStop(MISSION, '2026-12-01T10:00:00.123Z', CREATED, 'owner');
    expect(useLocationSharing.getState().stopNoticePending).toEqual([]);
  });
});
