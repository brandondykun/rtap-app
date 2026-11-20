import { renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';

import { useCallsignFlush } from './use-callsign-flush';

const mockFlush = jest.fn(async () => {});
jest.mock('./callsign-sync', () => ({ flushPendingCallsign: () => mockFlush() }));

it('flushes on mount and when the app comes to the foreground, and stops on unmount', async () => {
  useAccount.setState({ ...DEFAULT_ACCOUNT });
  let listener: (s: string) => void = () => {};
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, l: (s: string) => void) => {
    listener = l;
    return { remove };
  }) as never);
  const { unmount } = await renderHook(() => useCallsignFlush());
  expect(mockFlush).toHaveBeenCalledTimes(1);
  listener('background');
  expect(mockFlush).toHaveBeenCalledTimes(1);
  listener('active');
  expect(mockFlush).toHaveBeenCalledTimes(2);
  await unmount();
  expect(remove).toHaveBeenCalled();
});
