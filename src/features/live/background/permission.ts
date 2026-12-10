import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';

/** Location permission as background sharing needs it: Always, only While Using, or none. */
export type BackgroundPermission = 'always' | 'whenInUse' | 'denied';

/** What the system allows now. Throws when it can't be read. */
export async function backgroundPermission(): Promise<BackgroundPermission> {
  const always = await Location.getBackgroundPermissionsAsync();
  if (always.granted) return 'always';
  return (await Location.getForegroundPermissionsAsync()).granted ? 'whenInUse' : 'denied';
}

/**
 * Asks for Always, after the explanation sheet: the system request. On iOS it's the "Change to Always Allow" prompt; on
 * Android 11 and later the system opens the app's Location permission page (the only place it offers "Allow all the
 * time"), not App info. iOS shows its prompt only once per install: when the app never left the front (no prompt
 * appeared) and Always still isn't allowed, RTAP's page in Settings opens instead, where the sheet's step says to choose
 * Location, then Always. Whatever the answer, sharing goes on while the map is open; the permission is read again when
 * the app comes back to the front.
 */
export async function askForAlways(os: typeof Platform.OS = Platform.OS): Promise<void> {
  let dialogShown = false;
  const sub = AppState.addEventListener('change', (state) => {
    if (state !== 'active') dialogShown = true;
  });
  try {
    const { granted } = await Location.requestBackgroundPermissionsAsync();
    if (os === 'ios' && !granted && !dialogShown) await Linking.openSettings();
  } catch (e) {
    console.warn('[live] asking for Always', e);
  } finally {
    sub.remove();
  }
}

/**
 * The permission, read on mount and again each time `active` turns true (the app back in front: it may have been
 * changed in Settings). Null until first read, so nothing that depends on it shows a guess; a read that fails keeps the
 * last one.
 */
export function useBackgroundPermissionWhile(active: boolean): BackgroundPermission | null {
  const [permission, setPermission] = useState<BackgroundPermission | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    backgroundPermission().then(
      (next) => {
        if (live) setPermission(next);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [active]);
  return permission;
}

const inFront = (state: string | null | undefined) => state !== 'background' && state !== 'inactive';

/** Whether the app is in front, following AppState (a brief iOS `inactive`, a system prompt, counts as not). */
function useAppActive(): boolean {
  const [active, setActive] = useState(() => inFront(AppState.currentState));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setActive(inFront(state)));
    return () => sub.remove();
  }, []);
  return active;
}

/** `useBackgroundPermissionWhile`, following the app's own state: read on mount and each time the app comes back. */
export function useBackgroundPermission(): BackgroundPermission | null {
  return useBackgroundPermissionWhile(useAppActive());
}
