import { AppState } from 'react-native';

import { appInFront } from './app-in-front';

const setAppState = (state: unknown) => Object.defineProperty(AppState, 'currentState', { value: state, configurable: true, writable: true });

describe('appInFront', () => {
  it.each([
    ['active', true],
    ['background', false],
    ['inactive', false],
    ['unknown', true],
    [null, true],
  ])('%s: %s', (state, inFront) => {
    setAppState(state);
    expect(appInFront()).toBe(inFront);
  });
});
