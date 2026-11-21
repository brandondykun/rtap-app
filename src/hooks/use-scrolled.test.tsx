import { act, renderHook } from '@testing-library/react-native';

import { useScrolled } from './use-scrolled';

const at = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y } } }) as never;

describe('useScrolled', () => {
  it('is false at the top and true once the content has scrolled under the header', async () => {
    const { result } = await renderHook(() => useScrolled());
    expect(result.current.scrolled).toBe(false);
    await act(() => result.current.onScroll(at(12)));
    expect(result.current.scrolled).toBe(true);
    await act(() => result.current.onScroll(at(0)));
    expect(result.current.scrolled).toBe(false);
  });
});
