import { act, renderHook } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { AppState, Linking, type AppStateStatus } from 'react-native';

import { askForAlways, backgroundPermission, useBackgroundPermission } from './permission';

const getBackground = Location.getBackgroundPermissionsAsync as jest.Mock;
const getForeground = Location.getForegroundPermissionsAsync as jest.Mock;
const GRANTED = { status: 'granted', granted: true };
const DENIED = { status: 'denied', granted: false };

/** Sets what the system says: Always (background granted), While Using (only foreground) or neither. */
function allow(permission: 'always' | 'whenInUse' | 'denied') {
  getBackground.mockResolvedValue(permission === 'always' ? GRANTED : DENIED);
  getForeground.mockResolvedValue(permission === 'denied' ? DENIED : GRANTED);
}

afterEach(() => {
  getBackground.mockReset().mockResolvedValue(DENIED);
  getForeground.mockReset().mockResolvedValue(DENIED);
});

describe('backgroundPermission', () => {
  it.each(['always', 'whenInUse', 'denied'] as const)('reads %s', async (permission) => {
    allow(permission);
    await expect(backgroundPermission()).resolves.toBe(permission);
  });
});

describe('askForAlways', () => {
  const request = Location.requestBackgroundPermissionsAsync as jest.Mock;
  beforeEach(() => request.mockClear());

  it('iOS: the system request', async () => {
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    await askForAlways('ios', '18.0');
    expect(request).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("Android 11 and later: the app's Settings page (the system shows Always only there)", async () => {
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    await askForAlways('android', 30);
    expect(open).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it('Android 10: the system request', async () => {
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    await askForAlways('android', 29);
    expect(request).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it('a request that fails is left (sharing goes on while the map is open)', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    request.mockRejectedValueOnce(new Error('no'));
    await expect(askForAlways('ios', '18.0')).resolves.toBeUndefined();
    warn.mockRestore();
  });
});

describe('useBackgroundPermission', () => {
  let appStateCb: ((s: AppStateStatus) => void) | null = null;
  beforeEach(() => {
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => {
      appStateCb = cb as (s: AppStateStatus) => void;
      return { remove: () => (appStateCb = null) } as ReturnType<typeof AppState.addEventListener>;
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('is null until read (nothing to show yet), then the permission', async () => {
    allow('whenInUse');
    let answer: (v: typeof GRANTED) => void = () => {};
    getForeground.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const hook = await renderHook(() => useBackgroundPermission());
    expect(hook.result.current).toBeNull();
    await act(async () => answer(GRANTED));
    expect(hook.result.current).toBe('whenInUse');
  });

  it('reads it again when the app comes back to the front (changed in Settings)', async () => {
    allow('whenInUse');
    const hook = await renderHook(() => useBackgroundPermission());
    await act(async () => {});
    expect(hook.result.current).toBe('whenInUse');
    allow('always');
    await act(async () => appStateCb?.('background'));
    expect(hook.result.current).toBe('whenInUse');
    await act(async () => appStateCb?.('active'));
    expect(hook.result.current).toBe('always');
  });

  it('a read that fails keeps the last one', async () => {
    allow('always');
    const hook = await renderHook(() => useBackgroundPermission());
    await act(async () => {});
    getBackground.mockRejectedValueOnce(new Error('no'));
    await act(async () => appStateCb?.('active'));
    expect(hook.result.current).toBe('always');
  });
});
