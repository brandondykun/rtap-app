import { renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';

import { useMeRefresh } from './use-me-refresh';

const mockRefresh = jest.fn(async () => {});
jest.mock('./refresh-me', () => ({ refreshMe: () => mockRefresh() }));

it('refreshes on mount and on foreground while signed in, never signed out', async () => {
  let listener: (s: string) => void = () => {};
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, l: (s: string) => void) => {
    listener = l;
    return { remove };
  }) as never);
  useAccount.setState({ ...DEFAULT_ACCOUNT });
  const { unmount } = await renderHook(() => useMeRefresh());
  listener('active');
  expect(mockRefresh).not.toHaveBeenCalled();
  useAccount.setState({ user: { id: 'u' } as never });
  listener('background');
  expect(mockRefresh).not.toHaveBeenCalled();
  listener('active');
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  await unmount();
  expect(remove).toHaveBeenCalled();
});
