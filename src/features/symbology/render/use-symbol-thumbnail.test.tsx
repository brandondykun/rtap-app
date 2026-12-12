import { renderHook, waitFor } from '@testing-library/react-native';

import { useSymbolThumbnail, warmSymbolThumbnails } from './use-symbol-thumbnail';

const mockGet = jest.fn(async (sidc: string, opts?: { trimmed?: boolean }) => ({ uri: `file:///s/${sidc}${opts?.trimmed ? '-trim' : ''}.png`, scale: 3 }));
jest.mock('./get-symbol-image', () => ({ getSymbolImage: (s: string, o?: { trimmed?: boolean }) => mockGet(s, o) }));

it('resolves the trimmed thumbnail, null until it is ready', async () => {
  const { result } = await renderHook(() => useSymbolThumbnail('GFGPGPPK------X'));
  await waitFor(() => expect(result.current).toEqual({ uri: 'file:///s/GFGPGPPK------X-trim.png' }));
  expect(mockGet).toHaveBeenCalledWith('GFGPGPPK------X', { trimmed: true });
});

it('warms thumbnails one after another, after the delay, until stopped', async () => {
  jest.useFakeTimers();
  try {
    mockGet.mockClear();
    let release: () => void = () => {};
    const held = (sidc: string) => new Promise<{ uri: string; scale: number }>((resolve) => (release = () => resolve({ uri: `file:///s/${sidc}.png`, scale: 3 })));
    mockGet.mockImplementationOnce(held).mockImplementationOnce(held);
    const stop = warmSymbolThumbnails(['A', 'B', 'C'], 400);
    jest.advanceTimersByTime(399);
    expect(mockGet).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    // The second waits for the first.
    expect(mockGet.mock.calls).toEqual([['A', { trimmed: true }]]);
    release();
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
    expect(mockGet).toHaveBeenLastCalledWith('B', { trimmed: true });
    // Stopped while B draws: C is skipped.
    stop();
    release();
    await new Promise(jest.requireActual('timers').setImmediate);
    expect(mockGet).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});

it('draws nothing when stopped before the delay', () => {
  jest.useFakeTimers();
  try {
    mockGet.mockClear();
    warmSymbolThumbnails(['A'], 400)();
    jest.advanceTimersByTime(1000);
    expect(mockGet).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});
