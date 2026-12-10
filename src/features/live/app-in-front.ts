import { AppState } from 'react-native';

/**
 * Whether the app is in front, as far as anything shown now would be seen: false only while it's in the background or
 * inactive (locked, or another app over it). A state not known yet (null, `unknown`) counts as in front: the app was
 * opened, not woken by the system, which always reports `background`.
 */
export function appInFront(): boolean {
  const state = AppState.currentState;
  return state !== 'background' && state !== 'inactive';
}
