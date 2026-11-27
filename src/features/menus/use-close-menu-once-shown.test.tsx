import { act, renderHook } from '@testing-library/react-native';

import { INITIAL_MENU, useMenu } from '@/stores/menu';

import { useCloseMenuOnceShown } from './use-close-menu-once-shown';

type Listener = (e: { data: { closing: boolean } }) => void;
const mockListeners: Record<string, Listener[]> = {};
jest.mock('expo-router', () => ({
  useNavigation: () => ({
    addListener: (event: string, listener: Listener) => {
      (mockListeners[event] ??= []).push(listener);
      return () => {
        mockListeners[event] = mockListeners[event].filter((l) => l !== listener);
      };
    },
  }),
}));
const emit = (event: string, closing: boolean) => act(() => (mockListeners[event] ?? []).forEach((l) => l({ data: { closing } })));

beforeEach(() => {
  for (const k of Object.keys(mockListeners)) delete mockListeners[k];
  useMenu.setState(INITIAL_MENU);
  useMenu.getState().openMenu('app.root', {});
});

describe('useCloseMenuOnceShown', () => {
  it('leaves the map menu open while the screen slides in, and closes it once the screen covers the map', async () => {
    await renderHook(() => useCloseMenuOnceShown());
    expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['app.root']);
    await emit('transitionStart', false);
    expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['app.root']);
    await emit('transitionEnd', false);
    expect(useMenu.getState().stack).toEqual([]);
  });

  it('the screen sliding away is not it being shown', async () => {
    await renderHook(() => useCloseMenuOnceShown());
    await emit('transitionEnd', true);
    expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['app.root']);
  });

  it('closes the menu as the screen goes, should its arrival never have been reported', async () => {
    const view = await renderHook(() => useCloseMenuOnceShown());
    await act(() => view.unmount());
    expect(useMenu.getState().stack).toEqual([]);
  });
});
