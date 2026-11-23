import { act, fireEvent, screen } from '@testing-library/react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import * as Reanimated from 'react-native-reanimated';

import { renderWithProviders } from '@/test-utils/render';

import { Reveal, revealSteps } from './Reveal';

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
  expect(StyleSheet.flatten(screen.getByTestId('reveal').props.style)).toMatchObject({ height: 'auto' });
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

// The box swaps its natural height for a number of points as it starts to close (on the UI thread), while React lays out
// the content. If the content left the layout first, the box would be empty at its natural height for a frame: nothing
// tall, so what is under it would jump up and back. Kept in the layout, the box is as tall either way.
it('keeps its content in the layout as it closes, so the box never empties for a frame', async () => {
  await renderWithProviders(<Harness initial />);
  jest.spyOn(Reanimated, 'withTiming').mockImplementation(((to: number) => to) as typeof Reanimated.withTiming);
  await flip(false);
  const content = screen.getByTestId('reveal-content', { includeHiddenElements: true });
  expect(StyleSheet.flatten(content.props.style)?.position).toBeUndefined();
});

it('measures its content out of the layout while it opens', async () => {
  jest.spyOn(Reanimated, 'withTiming').mockImplementation(((to: number) => to) as typeof Reanimated.withTiming);
  await renderWithProviders(<Harness initial={false} />);
  await flip(true);
  expect(StyleSheet.flatten(screen.getByTestId('reveal-content').props.style)).toMatchObject({ position: 'absolute' });
});

// Never part-drawn: opening, the room opens first and the content fades in whole as it settles; closing, the content
// fades out first and then the room closes.
it('opens the room before fading the content in, and fades it out before closing the room', () => {
  const open = revealSteps(true);
  // The fade starts as the room is settling (its eased height is nearly all there), so there is no pause between them.
  expect(open.fade.delay).toBeGreaterThanOrEqual(open.room.delay + open.room.duration / 2);
  expect(open.fade.delay).toBeLessThan(open.room.delay + open.room.duration);
  const close = revealSteps(false);
  expect(close.room.delay).toBeGreaterThanOrEqual(close.fade.delay + close.fade.duration);
  // One section opening as another closes (search opening as the account section folds): their rooms move at the same
  // time, so the total height holds steady instead of growing and then shrinking back.
  expect(open.room).toEqual(close.room);
  // The fade is quick next to the room.
  expect(open.fade.duration).toBeLessThan(open.room.duration);
});

// Closing, the content stays in the layout, where a phone may squeeze it with the shrinking box. Those shrinking sizes
// must not become its height, or it would close faster than what opens beside it (the screen rising too far, then
// settling back), and open again short.
it('keeps the height it was open at, ignoring the sizes it is squeezed to while closing', async () => {
  await renderWithProviders(<Harness initial />);
  const layout = (height: number) =>
    fireEvent(screen.getByTestId('reveal-content', { includeHiddenElements: true }), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height } } });
  await layout(64);
  // Animations never finish here: it is caught closing, then opening again.
  jest.spyOn(Reanimated, 'withTiming').mockImplementation(((to: number) => to) as typeof Reanimated.withTiming);
  await flip(false);
  await layout(20);
  await flip(true);
  expect(StyleSheet.flatten(screen.getByTestId('reveal').props.style)).toMatchObject({ height: 64 });
});

// Measured out of the layout (opening) and in it (at rest), a phone can round the same content to sizes a pixel apart.
// Opening to the out-of-layout size would leave a last pixel's nudge when it comes to rest; it opens to the size it had
// at rest instead.
it('opens to the height it had at rest, not one measured out of the layout on the way', async () => {
  await renderWithProviders(<Harness initial />);
  const layout = (height: number) =>
    fireEvent(screen.getByTestId('reveal-content', { includeHiddenElements: true }), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height } } });
  await layout(65);
  jest.spyOn(Reanimated, 'withTiming').mockImplementation(((to: number) => to) as typeof Reanimated.withTiming);
  await flip(false);
  await flip(true);
  await layout(64.67);
  expect(StyleSheet.flatten(screen.getByTestId('reveal').props.style)).toMatchObject({ height: 65 });
});
