import { act, screen } from '@testing-library/react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import * as Reanimated from 'react-native-reanimated';

import { renderWithProviders } from '@/test-utils/render';

import { Reveal, revealFrame } from './Reveal';

const at = (shown: boolean) => (
  <Reveal testID="reveal" shown={shown}>
    <Text>Inside</Text>
  </Reveal>
);

// rerender drops the providers (and so remounts): the harness flips `shown` in place instead.
const control = { setShown: (_shown: boolean) => {} };
function Harness({ initial }: { initial: boolean }) {
  const [shown, set] = useState(initial);
  useEffect(() => {
    control.setShown = set;
  }, []);
  return at(shown);
}
const flip = (shown: boolean) => act(async () => control.setShown(shown));

afterEach(() => jest.restoreAllMocks());

it('shown from the start: its content at its natural height, in reach', async () => {
  await renderWithProviders(at(true));
  expect(screen.getByText('Inside')).toBeTruthy();
  expect(StyleSheet.flatten(screen.getByTestId('reveal').props.style)).toMatchObject({ height: 'auto', opacity: 1 });
});

it('hidden from the start: nothing there', async () => {
  await renderWithProviders(at(false));
  expect(screen.queryByText('Inside')).toBeNull();
});

it('opens to show its content, and is gone once closed', async () => {
  await renderWithProviders(<Harness initial={false} />);
  await flip(true);
  expect(screen.getByText('Inside')).toBeTruthy();
  await flip(false);
  expect(screen.queryByText('Inside')).toBeNull();
});

it('while closing, stays on screen but out of reach of touch and screen readers', async () => {
  await renderWithProviders(<Harness initial />);
  // The close never finishes here, so it is caught part way.
  jest.spyOn(Reanimated, 'withTiming').mockImplementation(((to: number) => to) as typeof Reanimated.withTiming);
  await flip(false);
  const box = screen.getByTestId('reveal', { includeHiddenElements: true });
  expect(box.props.pointerEvents).toBe('none');
  expect(box.props.accessibilityElementsHidden).toBe(true);
});

// The content rides on the bottom edge of the opening box, so its bottom (a field's outline) shows the whole way and its
// top comes into view last, as if it slides out from under what is above.
it('keeps the content flush with the bottom of the opening box, all the way', () => {
  for (const p of [0, 0.1, 0.5, 0.9, 1]) {
    const f = revealFrame(p, 64);
    expect(f.height).toBeCloseTo(64 * p);
    expect(f.translateY + 64).toBeCloseTo(f.height);
  }
  expect(revealFrame(1, 64)).toMatchObject({ opacity: 1, translateY: 0 });
  expect(revealFrame(0, 64).opacity).toBe(0);
});
