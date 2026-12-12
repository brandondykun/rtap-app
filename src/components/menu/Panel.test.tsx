import { act, fireEvent, render as rtlRender, screen, within } from '@testing-library/react-native';
import { useContext, useEffect } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { BackHandler, Dimensions, Platform, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { KeyboardController, KeyboardEvents } from 'react-native-keyboard-controller';
import * as Reanimated from 'react-native-reanimated';
import * as SafeArea from 'react-native-safe-area-context';

import { ThemeProvider } from '@/theme/ThemeProvider';


import { KEYBOARD_BAR_HEIGHT } from './KeyboardBar';
import { MenuHeader } from './MenuHeader';
import { MenuSelect } from './MenuSelect';
import { HEADER_SHADOW, Panel } from './Panel';
import { PanelScrollContext, PanelScrollerContext, usePanelReady } from './panel-header-slot';
import { detentHeights, drawerWidth, FOCUSED_FIELD_MARGIN, MINIMIZED_BAR_HEIGHT, minimizedBarSize, SHEET_CHROME_HEIGHT, SHEET_EDGE_HEIGHT } from './panel-geometry';

const Theme = ({ children }: { children: ReactNode }) => <ThemeProvider theme="dark">{children}</ThemeProvider>;
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: Theme });

const INSETS = { top: 0, right: 0, bottom: 0, left: 0 }; // the global safe-area mock reports zero insets
const TOP_RESERVED = 76;

function metrics() {
  const { width, height } = Dimensions.get('window');
  return { width, height, insets: INSETS, topReserved: TOP_RESERVED };
}

/** What a device does right after layout: the sheet learns how tall its content is (tall unless given). */
const measure = (height = 5000) => fireEvent(screen.getByTestId('menu-panel-content'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: height } } });

function Probe({ onMount }: { onMount: () => void }) {
  useEffect(() => {
    onMount();
  }, [onMount]);
  return <Text>content</Text>;
}

describe('Panel', () => {
  it('opens a bottom sheet at its initial detent and publishes its frame', async () => {
    const onFrameChange = jest.fn();
    await render(
      <Panel landscape={false} detents={['peek', 'half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={onFrameChange}>
        <Text>content</Text>
      </Panel>,
    );
    expect(screen.getByText('content')).toBeTruthy();
    expect(screen.getByTestId('menu-panel-handle')).toBeTruthy();
    await measure();
    expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: detentHeights(metrics()).half });
  });

  it('opens the bottom sheet by sliding it up at its full height, never growing its height', async () => {
    const timing = jest.spyOn(Reanimated, 'withTiming');
    await render(
      <Panel landscape={false} detents={['peek', 'half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={jest.fn()}>
        <Text>content</Text>
      </Panel>,
    );
    timing.mockClear();
    await measure();
    // One animation: the slide from below to 0. The height is set at once, not eased to the detent's.
    expect(timing.mock.calls.map(([to]) => to)).toEqual([0]);
    timing.mockRestore();
  });

  // Closed at no height, the sheet laid its header out at 0 (Android): its real height came only once the sheet opened,
  // so it opened short and grew, moving the map twice. Waiting, it is laid out at a real height, below the screen.
  it('while waiting to open, is laid out at a real height but kept below the screen, and reports nothing', async () => {
    const onFrameChange = jest.fn();
    await render(
      <Panel landscape={false} detents={['peek', 'half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={onFrameChange}>
        <Text>content</Text>
      </Panel>,
    );
    const style = StyleSheet.flatten(screen.getByTestId('menu-panel').props.style);
    const full = detentHeights(metrics()).full;
    expect(style.height).toBe(full);
    expect(style.transform).toEqual(expect.arrayContaining([{ translateY: full }]));
    expect(onFrameChange).not.toHaveBeenCalled();
    await measure(180);
    expect(onFrameChange.mock.calls).toEqual([[{ side: 'bottom', size: 180 + SHEET_CHROME_HEIGHT }]]);
    expect(StyleSheet.flatten(screen.getByTestId('menu-panel').props.style).height).toBe(180 + SHEET_CHROME_HEIGHT);
  });

  it('opens a left drawer in landscape', async () => {
    const onFrameChange = jest.fn();
    await render(
      <Panel landscape detents={['half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={onFrameChange}>
        <Text>content</Text>
      </Panel>,
    );
    expect(screen.queryByTestId('menu-panel-handle')).toBeNull();
    expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'left', size: drawerWidth(metrics()) });
  });

  it('lays the landscape drawer out at its full width at once and slides it in, never growing its width', async () => {
    await render(
      <Panel landscape detents={['half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={jest.fn()}>
        <Text>content</Text>
      </Panel>,
    );
    const style = StyleSheet.flatten(screen.getByTestId('menu-panel').props.style);
    expect(style.width).toBe(drawerWidth(metrics()));
    expect(style.transform).toContainEqual({ translateX: expect.any(Number) });
  });

  it('falls back to the new initial detent when the menu changes to one without the current detent', async () => {
    const onFrameChange = jest.fn();
    const ui = (detents: ('peek' | 'half' | 'full')[], initialDetent: 'peek' | 'half') => (
      <Panel landscape={false} detents={detents} initialDetent={initialDetent} topReserved={TOP_RESERVED} onFrameChange={onFrameChange}>
        <Text>content</Text>
      </Panel>
    );
    const { rerender } = await render(ui(['peek', 'half', 'full'], 'peek'));
    await measure();
    expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: detentHeights(metrics()).peek });
    await rerender(ui(['half', 'full'], 'half'));
    expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: detentHeights(metrics()).half });
  });

  it('does not bring back an earlier detent after a menu that does not allow it', async () => {
    const onFrameChange = jest.fn();
    const ui = (detents: ('peek' | 'half' | 'full')[], initialDetent: 'peek' | 'half') => (
      <Panel landscape={false} detents={detents} initialDetent={initialDetent} topReserved={TOP_RESERVED} onFrameChange={onFrameChange}>
        <Text>content</Text>
      </Panel>
    );
    const { rerender } = await render(ui(['peek', 'half', 'full'], 'peek'));
    await measure();
    await rerender(ui(['half', 'full'], 'half'));
    await rerender(ui(['peek', 'half', 'full'], 'half'));
    expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: detentHeights(metrics()).half });
  });

  it('keeps the keyboard bar previous / next among its own fields', async () => {
    await render(
      <Panel landscape={false} detents={['half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={jest.fn()}>
        <Text>content</Text>
      </Panel>,
    );
    const group = screen.getByTestId('menu-panel-fields');
    expect(group.type).toBe('KeyboardToolbar.Group');
    expect(group).toContainElement(screen.getByText('content'));
  });

  it("shows a dropdown's choices as a page over the menu, at the same height, and Back returns to the menu as it was", async () => {
    const onFrameChange = jest.fn();
    const onChange = jest.fn();
    const close = jest.fn();
    const letters = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel'].map((label) => ({ value: label.toLowerCase(), label }));
    await render(
      <Panel landscape={false} detents={['peek', 'half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={onFrameChange}>
        <MenuHeader title="Add unit" leading={{ label: 'Close', onPress: close }} />
        <MenuSelect label="Echelon" options={letters} value="alpha" onChange={onChange} />
      </Panel>,
    );
    await measure(300);
    const frame = onFrameChange.mock.lastCall;
    await fireEvent.press(screen.getByLabelText('Echelon: Alpha'));
    const page = screen.getByTestId('menu-panel-page');
    expect(page).toContainElement(screen.getByText('Hotel'));
    // The search box shows only once its header button is pressed.
    expect(screen.queryByLabelText('Search echelon')).toBeNull();
    // Its own header row (Back, the field's name) in place of the menu's; the menu stays mounted under it.
    expect(screen.getByText('Echelon', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('Add unit')).toBeNull();
    expect(screen.getByTestId('menu-panel-content', { includeHiddenElements: true })).toBeTruthy();
    expect(onFrameChange.mock.lastCall).toEqual(frame);
    await fireEvent.press(screen.getByLabelText('Back'));
    expect(screen.queryByTestId('menu-panel-page')).toBeNull();
    expect(screen.getByText('Add unit')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    // Picking one goes back too, and the next opening starts with the whole list, its search closed.
    await fireEvent.press(screen.getByLabelText('Echelon: Alpha'));
    await fireEvent.press(screen.getByLabelText('Open search'));
    await fireEvent.changeText(screen.getByLabelText('Search echelon'), 'ch');
    await fireEvent.press(screen.getByText('Charlie'));
    expect(onChange).toHaveBeenCalledWith('charlie');
    expect(screen.queryByTestId('menu-panel-page')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Echelon: Alpha'));
    expect(screen.queryByLabelText('Search echelon')).toBeNull();
    expect(screen.getByText('Bravo')).toBeTruthy();
  });

  it("opens a dropdown page's search from its header, focused, and closes and clears it the same way", async () => {
    const letters = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel'].map((label) => ({ value: label.toLowerCase(), label }));
    await render(
      <Panel landscape={false} detents={['half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={jest.fn()}>
        <MenuHeader title="Add unit" />
        <MenuSelect label="Echelon" options={letters} value="alpha" onChange={jest.fn()} />
        <MenuSelect label="Type" options={letters.slice(0, 3)} value="alpha" onChange={jest.fn()} />
      </Panel>,
    );
    await fireEvent.press(screen.getByLabelText('Echelon: Alpha'));
    const button = screen.getByLabelText('Open search');
    expect(button).not.toBeSelected();
    await fireEvent.press(button);
    const field = screen.getByLabelText('Search echelon');
    expect(field).toHaveProp('autoFocus', true);
    expect(screen.getByLabelText('Close search')).toBeSelected();
    await fireEvent.changeText(field, 'ot');
    expect(screen.queryByText('Bravo')).toBeNull();
    expect(screen.getByText('Hotel')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Close search'));
    expect(screen.queryByLabelText('Search echelon')).toBeNull();
    expect(screen.getByText('Bravo')).toBeTruthy();
    // Reopened, it starts empty.
    await fireEvent.press(screen.getByLabelText('Open search'));
    expect(screen.getByLabelText('Search echelon')).toHaveProp('value', '');
    await fireEvent.press(screen.getByLabelText('Back'));
    // A short list has no search button.
    await fireEvent.press(screen.getByLabelText('Type: Alpha'));
    expect(screen.queryByLabelText('Open search')).toBeNull();
  });

  it("keeps a dropdown's whole page drawn, its background too, until it has slid out", async () => {
    let finish: ((done: boolean) => void) | undefined;
    const timing = jest.spyOn(Reanimated, 'withTiming').mockImplementation(((to: number, _config: unknown, callback?: (done: boolean) => void) => {
      if (callback) finish = callback;
      return to;
    }) as typeof Reanimated.withTiming);
    try {
      await render(
        <Panel landscape={false} detents={['half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={jest.fn()}>
          <MenuHeader title="Add unit" />
          <MenuSelect label="Type" options={[{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Bravo' }]} value="a" onChange={jest.fn()} />
        </Panel>,
      );
      await fireEvent.press(screen.getByLabelText('Type: Alpha'));
      await fireEvent.press(screen.getByLabelText('Back'));
      // Sliding out: the menu's header is back, the page is still drawn on its background and takes no touches.
      expect(screen.getByText('Add unit')).toBeTruthy();
      const leaving = screen.getByTestId('menu-panel-page-leaving', { includeHiddenElements: true });
      expect(leaving).toHaveProp('pointerEvents', 'none');
      expect(StyleSheet.flatten(leaving.props.style)).toMatchObject({ backgroundColor: expect.any(String) });
      expect(within(leaving).getByText('Bravo', { includeHiddenElements: true })).toBeTruthy();
      await act(() => finish?.(true));
      expect(screen.queryByTestId('menu-panel-page-leaving', { includeHiddenElements: true })).toBeNull();
    } finally {
      timing.mockRestore();
    }
  });

  it("goes back from a dropdown's page with Android's back button", async () => {
    const listeners: (() => boolean)[] = [];
    const add = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, fn) => {
      listeners.push(fn as () => boolean);
      return { remove: () => listeners.splice(listeners.indexOf(fn as () => boolean), 1) };
    });
    try {
      await render(
        <Panel landscape={false} detents={['half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={jest.fn()}>
          <MenuHeader title="Add unit" />
          <MenuSelect label="Type" options={[{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Bravo' }]} value="a" onChange={jest.fn()} />
        </Panel>,
      );
      expect(listeners).toHaveLength(0);
      await fireEvent.press(screen.getByLabelText('Type: Alpha'));
      expect(screen.getByTestId('menu-panel-page')).toBeTruthy();
      expect(listeners).toHaveLength(1);
      await act(() => {
        expect(listeners[0]()).toBe(true);
      });
      expect(screen.queryByTestId('menu-panel-page')).toBeNull();
      expect(listeners).toHaveLength(0);
    } finally {
      add.mockRestore();
    }
  });

  it('keeps its content mounted when the orientation changes', async () => {
    const onMount = jest.fn();
    const onFrameChange = jest.fn();
    const ui = (landscape: boolean) => (
      <Panel landscape={landscape} detents={['half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={onFrameChange}>
        <Probe onMount={onMount} />
      </Panel>
    );
    const { rerender } = await render(ui(false));
    await rerender(ui(true));
    expect(onMount).toHaveBeenCalledTimes(1);
    expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'left', size: drawerWidth(metrics()) });
  });

  it('returns to the user detent after repeated keyboard shows', async () => {
    const handlers: Record<string, (e?: unknown) => void> = {};
    const spy = jest.spyOn(KeyboardEvents, 'addListener').mockImplementation(((event: string, cb: (e?: unknown) => void) => {
      // Every listener for the event runs, as on a device.
      const prev = handlers[event];
      handlers[event] = prev ? (e?: unknown) => (prev(e), cb(e)) : cb;
      return { remove: jest.fn() };
    }) as never);
    const onFrameChange = jest.fn();
    await render(
      <Panel landscape={false} detents={['peek', 'half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={onFrameChange}>
        <Text>content</Text>
      </Panel>,
    );
    await measure();
    const show = handlers.keyboardWillShow;
    const hide = handlers.keyboardWillHide;
    await act(async () => show({ height: 300 }));
    await act(async () => show({ height: 300 }));
    expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: detentHeights(metrics()).full });
    await act(async () => hide());
    expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: detentHeights(metrics()).half });
    spy.mockRestore();
  });

  describe('typing into a field', () => {
    /** Keyboard controller listeners by event; each event's last listener is the Panel's own keyboard-up handling. */
    function captureKeyboard() {
      const handlers: Record<string, (e?: unknown) => void> = {};
      jest.spyOn(KeyboardEvents, 'addListener').mockImplementation(((event: string, cb: (e?: unknown) => void) => {
        // Every listener for the event runs, as on a device.
        const prev = handlers[event];
        handlers[event] = prev ? (e?: unknown) => (prev(e), cb(e)) : cb;
        return { remove: jest.fn() };
      }) as never);
      return handlers;
    }
    const keyboardShown = { height: 300 };

    afterEach(() => {
      jest.restoreAllMocks();
      jest.useRealTimers();
    });

    const padding = () => StyleSheet.flatten(screen.getByTestId('menu-panel-content').props.style).paddingBottom;
    const nextFrame = () => act(async () => new Promise((done) => requestAnimationFrame(() => done(undefined))));

    it('leaves room for the keyboard after its content, outside what the sheet fits to, and never asks iOS for its own', async () => {
      await render(
        <Panel landscape detents={['half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={jest.fn()}>
          <Text>content</Text>
        </Panel>,
      );
      // The panel makes the room itself (on the UI thread, following the keyboard), so iOS must not add its own as well.
      expect(screen.getByTestId('menu-panel-scroll')).toHaveProp('automaticallyAdjustKeyboardInsets', false);
      const scroll = screen.getByTestId('menu-panel-scroll');
      expect(scroll).toContainElement(screen.getByTestId('menu-panel-keyboard-room'));
      expect(screen.getByTestId('menu-panel-content')).not.toContainElement(screen.getByTestId('menu-panel-keyboard-room'));
      expect(padding()).toBe(16);
    });

    it.each([
      ['iOS', 'ios'],
      ['Android', 'android'],
    ] as const)('on %s, scrolls to the focused field as the keyboard starts to open, a frame after the room is laid out', async (_name, os) => {
      jest.replaceProperty(Platform, 'OS', os);
      const handlers = captureKeyboard();
      const focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(null as never);
      await render(
        <Panel landscape={false} detents={['peek', 'half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={jest.fn()}>
          <Text>content</Text>
        </Panel>,
      );
      await act(async () => handlers.keyboardWillShow(keyboardShown));
      await nextFrame();
      expect(focused).toHaveBeenCalled();
    });

    it('in a menu that scrolls itself, leaves the keyboard and its bar as room on its list, then scrolls once that is laid out', async () => {
      const handlers = captureKeyboard();
      const focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(null as never);
      function List() {
        const scroller = useContext(PanelScrollerContext);
        return <Text testID="list-padding">{scroller?.contentContainerStyle.paddingBottom}</Text>;
      }
      const listPadding = () => Number(screen.getByTestId('list-padding').props.children);
      await render(
        <Panel landscape detents={['half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={jest.fn()} ownScroll>
          <List />
        </Panel>,
      );
      expect(listPadding()).toBe(16);
      await act(async () => handlers.keyboardWillShow(keyboardShown));
      expect(listPadding()).toBe(16 + 300 + KEYBOARD_BAR_HEIGHT);
      await nextFrame();
      expect(focused).toHaveBeenCalled();
      await act(async () => handlers.keyboardDidHide());
      expect(listPadding()).toBe(16);
    });

    it('scrolls the field to the top by where it sits in the content, and again once the keyboard is up', async () => {
      const handlers = captureKeyboard();
      const content = {};
      jest.spyOn(ScrollView.prototype as unknown as { getInnerViewRef: () => unknown }, 'getInnerViewRef').mockReturnValue(content);
      const scrollTo = jest.mocked(ScrollView.prototype.scrollTo);
      const field = { measureLayout: jest.fn((relativeTo: unknown, ok: (x: number, y: number) => void) => relativeTo === content && ok(0, 400)) };
      jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(field as never);
      await render(
        <Panel landscape detents={['half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={jest.fn()}>
          <Text>content</Text>
        </Panel>,
      );
      scrollTo.mockClear();
      await act(async () => handlers.keyboardWillShow(keyboardShown));
      await nextFrame();
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 400 - FOCUSED_FIELD_MARGIN, animated: true });
      await act(async () => handlers.keyboardDidShow(keyboardShown));
      await nextFrame();
      expect(scrollTo).toHaveBeenCalledTimes(2);
    });
  });

  describe('the menu header', () => {
    const withHeader = (onFrameChange = jest.fn(), onClose = jest.fn(), landscape = false) => (
      <Panel landscape={landscape} detents={['peek', 'half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={onFrameChange}>
        <MenuHeader title="Settings" leading={{ label: 'Close', onPress: onClose }} trailing={{ label: 'Save', onPress: jest.fn() }} />
        <Text>content</Text>
      </Panel>
    );

    it.each([[false], [true]])('stays pinned above the scrolling content (landscape=%s)', async (landscape) => {
      const onClose = jest.fn();
      await render(withHeader(jest.fn(), onClose, landscape));
      const header = screen.getByTestId('menu-panel-header');
      expect(screen.getByTestId('menu-panel')).toContainElement(header);
      expect(header).toContainElement(screen.getByText('Close'));
      expect(header).toContainElement(screen.getByLabelText('Save'));
      expect(screen.getByTestId('menu-panel-scroll')).not.toContainElement(screen.getByText('Close'));
      expect(screen.getByTestId('menu-panel-scroll')).toContainElement(screen.getByText('content'));
      await fireEvent.press(screen.getByText('Close'));
      expect(onClose).toHaveBeenCalled();
    });

    it.each([[false], [true]])('shows no drag grip with a header, which is itself the drag area (landscape=%s)', async (landscape) => {
      await render(withHeader(jest.fn(), jest.fn(), landscape));
      expect(screen.queryByTestId('menu-panel-grip')).toBeNull();
      expect(screen.queryByTestId('menu-panel-handle')).toBeNull();
    });

    it('counts the pinned header when fitting short content', async () => {
      const onFrameChange = jest.fn();
      await render(withHeader(onFrameChange));
      await fireEvent(screen.getByTestId('menu-panel-header'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 52 } } });
      await measure(180);
      // The header is the drag area, so there is no grip row to count.
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: 180 + SHEET_EDGE_HEIGHT + 52 });
    });

    // Android lays the header out at 0 before its real height: opening then would open 43 pt short and grow, moving the map twice.
    it('opens once, at the full height, when the header is first laid out at nothing', async () => {
      const onFrameChange = jest.fn();
      await render(withHeader(onFrameChange));
      const header = screen.getByTestId('menu-panel-header');
      await fireEvent(header, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 0 } } });
      await measure(180);
      expect(onFrameChange).not.toHaveBeenCalled();
      await fireEvent(header, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 52 } } });
      expect(onFrameChange.mock.calls).toEqual([[{ side: 'bottom', size: 180 + SHEET_EDGE_HEIGHT + 52 }]]);
    });

    // Android re-measures the header and content a pixel taller, then shorter, as the sheet settles: each new size
    // moved the map again (Activity flip-flopped ten times in half a second).
    it('ignores the header and content measuring less than a point different; a real change still resizes it', async () => {
      const onFrameChange = jest.fn();
      await render(withHeader(onFrameChange));
      const header = screen.getByTestId('menu-panel-header');
      const layoutHeader = (height: number) => fireEvent(header, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } });
      await layoutHeader(43.05);
      await measure(273.14);
      expect(onFrameChange).toHaveBeenCalledTimes(1);
      for (const [h, c] of [[42.67, 273.52], [43.05, 273.14], [43.05, 273.52], [42.67, 273.14]]) {
        await layoutHeader(h);
        await measure(c);
      }
      expect(onFrameChange).toHaveBeenCalledTimes(1);
      await measure(320);
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: 320 + SHEET_EDGE_HEIGHT + 43.05 });
    });

    it('shows the next menu\'s header when the menu changes, and none once a menu without one is shown', async () => {
      const ui = (menu: 'root' | 'settings' | 'bare') => (
        <Panel landscape={false} detents={['half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} contentKey={menu} onFrameChange={jest.fn()}>
          {menu === 'bare' ? <Text key="bare">bare</Text> : <MenuHeader key={menu} title={menu} leading={{ label: menu === 'root' ? 'Close' : 'Back', onPress: jest.fn() }} />}
        </Panel>
      );
      const { rerender } = await render(ui('root'));
      expect(screen.getByTestId('menu-panel-header')).toHaveTextContent(/Close/);
      await rerender(ui('settings'));
      expect(screen.getByTestId('menu-panel-header')).toHaveTextContent(/Back/);
      await rerender(ui('bare'));
      expect(screen.queryByTestId('menu-panel-header')).toBeNull();
    });

    it('draws in place outside a panel', async () => {
      await render(<MenuHeader title="Settings" leading={{ label: 'Close', onPress: jest.fn() }} />);
      expect(screen.getByText('Close')).toBeTruthy();
      expect(screen.queryByTestId('menu-panel-header')).toBeNull();
    });
  });

  describe('fitting short content', () => {
    const sheet = (onFrameChange: jest.Mock, landscape = false) => (
      <Panel landscape={landscape} detents={['peek', 'half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={onFrameChange}>
        <Text>content</Text>
      </Panel>
    );

    it('opens only as tall as short content needs', async () => {
      const onFrameChange = jest.fn();
      await render(sheet(onFrameChange));
      await fireEvent(screen.getByTestId('menu-panel-content'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 180 } } });
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: 180 + SHEET_CHROME_HEIGHT });
    });

    it('shrinks to shorter content, unless it only grows (Layers switching to a shorter tab)', async () => {
      const entry = { id: 'layers' };
      const panel = (growOnly: boolean, onFrameChange: jest.Mock) => (
        <Panel landscape={false} detents={['peek', 'half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={onFrameChange} contentKey={entry} growOnly={growOnly}>
          <Text>content</Text>
        </Panel>
      );
      for (const growOnly of [false, true]) {
        const onFrameChange = jest.fn();
        await render(panel(growOnly, onFrameChange));
        await measure(240);
        await measure(120);
        expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: (growOnly ? 240 : 120) + SHEET_CHROME_HEIGHT });
        await measure(300);
        expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: 300 + SHEET_CHROME_HEIGHT });
        await screen.unmount();
      }
    });

    it('keeps its tallest height for a menu it comes back to, while it only grows', async () => {
      const layers = { id: 'layers' };
      const item = { id: 'unit.view' };
      const onFrameChange = jest.fn();
      const panel = (contentKey: object) => (
        <Panel landscape={false} detents={['peek', 'half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={onFrameChange} contentKey={contentKey} growOnly>
          <Text>content</Text>
        </Panel>
      );
      await render(panel(layers));
      await measure(240);
      await screen.rerender(panel(item));
      await measure(100);
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: 100 + SHEET_CHROME_HEIGHT });
      await screen.rerender(panel(layers));
      await measure(120);
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: 240 + SHEET_CHROME_HEIGHT });
    });

    it('stays closed until its content is measured, then opens once, straight to the fitted height', async () => {
      const onFrameChange = jest.fn();
      await render(sheet(onFrameChange));
      expect(onFrameChange).not.toHaveBeenCalled();
      await measure(180);
      expect(onFrameChange.mock.calls).toEqual([[{ side: 'bottom', size: 180 + SHEET_CHROME_HEIGHT }]]);
    });

    it('opens anyway when no measurement comes', async () => {
      jest.useFakeTimers();
      try {
        const onFrameChange = jest.fn();
        await render(sheet(onFrameChange));
        await act(async () => jest.advanceTimersByTime(250));
        expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: detentHeights(metrics()).half });
      } finally {
        jest.useRealTimers();
      }
    });

    describe('a menu that holds its opening until it is ready', () => {
      // Stands in for Activity: ready once its data is loaded and drawn.
      const Loading = ({ ready }: { ready: boolean }) => {
        usePanelReady(ready);
        return <Text>content</Text>;
      };
      const held = (onFrameChange: jest.Mock, landscape: boolean, ready: boolean) => (
        <Panel landscape={landscape} detents={['peek', 'half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={onFrameChange} holdUntilReady>
          <Loading ready={ready} />
        </Panel>
      );

      it('portrait: stays closed, even measured, until the menu is ready, then opens once', async () => {
        const onFrameChange = jest.fn();
        await render(held(onFrameChange, false, false));
        await measure(180);
        expect(onFrameChange).not.toHaveBeenCalled();
        await screen.rerender(held(onFrameChange, false, true));
        await measure(400);
        expect(onFrameChange.mock.calls).toEqual([[{ side: 'bottom', size: 400 + SHEET_CHROME_HEIGHT }]]);
      });

      it('landscape: the drawer stays off to the left until the menu is ready, then slides in once', async () => {
        const timing = jest.spyOn(Reanimated, 'withTiming');
        const onFrameChange = jest.fn();
        try {
          await render(held(onFrameChange, true, false));
          expect(onFrameChange).not.toHaveBeenCalled();
          expect(timing).not.toHaveBeenCalled();
          await screen.rerender(held(onFrameChange, true, true));
          expect(onFrameChange.mock.calls).toEqual([[{ side: 'left', size: drawerWidth(metrics()) }]]);
          expect(timing.mock.calls.map(([to]) => to)).toEqual([0]);
        } finally {
          timing.mockRestore();
        }
      });

      it.each([false, true])('opens anyway when the menu never says it is ready (landscape: %s)', async (landscape) => {
        jest.useFakeTimers();
        try {
          const onFrameChange = jest.fn();
          await render(held(onFrameChange, landscape, false));
          await act(async () => jest.advanceTimersByTime(250));
          expect(onFrameChange).toHaveBeenCalledWith(landscape ? { side: 'left', size: drawerWidth(metrics()) } : { side: 'bottom', size: detentHeights(metrics()).half });
        } finally {
          jest.useRealTimers();
        }
      });
    });

    it('holds its height when the menu changes until the new content is measured', async () => {
      const onFrameChange = jest.fn();
      const ui = (key: string) => (
        <Panel landscape={false} detents={['peek', 'half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} contentKey={key} onFrameChange={onFrameChange}>
          <Text>content</Text>
        </Panel>
      );
      const { rerender } = await render(ui('root'));
      await measure(180);
      await rerender(ui('settings'));
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: 180 + SHEET_CHROME_HEIGHT });
      await measure(5000);
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: detentHeights(metrics()).half });
      expect(onFrameChange).toHaveBeenCalledTimes(2);
    });

    it('keeps its detent for content taller than it', async () => {
      const onFrameChange = jest.fn();
      await render(sheet(onFrameChange));
      await fireEvent(screen.getByTestId('menu-panel-content'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 5000 } } });
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: detentHeights(metrics()).half });
    });

    it('still opens fully while the keyboard is up, so a focused field stays in view', async () => {
      const handlers: Record<string, (e?: unknown) => void> = {};
      const spy = jest.spyOn(KeyboardEvents, 'addListener').mockImplementation(((event: string, cb: (e?: unknown) => void) => {
        // Every listener for the event runs, as on a device.
        const prev = handlers[event];
        handlers[event] = prev ? (e?: unknown) => (prev(e), cb(e)) : cb;
        return { remove: jest.fn() };
      }) as never);
      try {
        const onFrameChange = jest.fn();
        await render(sheet(onFrameChange));
        await fireEvent(screen.getByTestId('menu-panel-content'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 180 } } });
        await act(async () => handlers.keyboardWillShow({ height: 300 }));
        expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: detentHeights(metrics()).full });
        await act(async () => handlers.keyboardWillHide());
        expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: 180 + SHEET_CHROME_HEIGHT });
      } finally {
        spy.mockRestore();
      }
    });

    it('does not change the landscape drawer', async () => {
      const onFrameChange = jest.fn();
      await render(sheet(onFrameChange, true));
      await fireEvent(screen.getByTestId('menu-panel-content'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 180 } } });
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'left', size: drawerWidth(metrics()) });
    });
  });

  describe('minimizing the landscape drawer', () => {
    const drawer = (props: { minimized: boolean; onMinimizedChange?: (m: boolean) => void; onFrameChange?: jest.Mock; landscape?: boolean }) => (
      <Panel
        landscape={props.landscape ?? true}
        detents={['half', 'full']}
        initialDetent="half"
        topReserved={TOP_RESERVED}
        title="Add unit"
        minimized={props.minimized}
        onMinimizedChange={props.onMinimizedChange ?? jest.fn()}
        onFrameChange={props.onFrameChange ?? jest.fn()}>
        <Text>content</Text>
      </Panel>
    );

    it('has a full-height rail on its right edge, holding just a chevron, that hides the drawer', async () => {
      const onMinimizedChange = jest.fn();
      await render(drawer({ minimized: false, onMinimizedChange }));
      const rail = screen.getByLabelText('Hide menu');
      expect(rail.props.testID).toBe('menu-panel-rail');
      // Part of the drawer (inside it, not floating beside it), spanning its height.
      expect(screen.getByTestId('menu-panel')).toContainElement(rail);
      expect(rail.props.className).toContain('h-full');
      // A slim rail: it should not take much from the menu.
      expect(StyleSheet.flatten(rail.props.style).width).toBe(16);
      expect(screen.queryByText(/hide/i)).toBeNull();
      // Square corners: the drawer's right edge (where the rail sits) is not rounded.
      expect(screen.getByTestId('menu-panel').props.className).not.toMatch(/rounded/);
      // No floating button while the drawer is open.
      expect(screen.queryByTestId('menu-panel-tab')).toBeNull();
      await fireEvent.press(rail);
      expect(onMinimizedChange).toHaveBeenCalledWith(true);
    });

    it('while minimized, frees the whole map, keeps the menu mounted, and the tab brings it back', async () => {
      const onMinimizedChange = jest.fn();
      const onFrameChange = jest.fn();
      await render(drawer({ minimized: true, onMinimizedChange, onFrameChange }));
      // No frame: the map, crosshair and controls use the full width.
      expect(onFrameChange).toHaveBeenLastCalledWith(null);
      // Still mounted, but hidden from screen readers while off screen.
      expect(screen.getByText('content', { includeHiddenElements: true })).toBeTruthy();
      expect(screen.queryByText('content')).toBeNull();
      await fireEvent.press(screen.getByLabelText('Show Add unit'));
      expect(onMinimizedChange).toHaveBeenCalledWith(false);
    });

    it('reports its width again when restored', async () => {
      const onFrameChange = jest.fn();
      const { rerender } = await render(drawer({ minimized: true, onFrameChange }));
      await rerender(drawer({ minimized: false, onFrameChange }));
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'left', size: drawerWidth(metrics()) });
    });

    it('turns the minimized tab into a floating button just past the notch, rounded on all corners', async () => {
      // The global safe-area mock is itself a jest.fn: restoring a spy would drop its zero insets, so put them back instead.
      const insets = jest.spyOn(SafeArea, 'useSafeAreaInsets').mockReturnValue({ top: 0, right: 0, bottom: 21, left: 59 });
      try {
        await render(drawer({ minimized: true }));
        const frame = StyleSheet.flatten(screen.getByTestId('menu-panel-tab-frame').props.style);
        expect(frame.left).toBe(59);
        expect(frame.width).toBe(36);
        const tab = screen.getByTestId('menu-panel-tab');
        expect(tab.props.className).toContain('rounded-xl');
        expect(tab.props.className).not.toContain('rounded-r-xl');
        expect(tab.props.className).not.toContain('border-l-0');
      } finally {
        insets.mockReturnValue(INSETS);
      }
    });

    it('shows the open menu on the minimized button: its icon, what it holds, and an expand chevron', async () => {
      await render(
        <Panel
          landscape
          detents={['half', 'full']}
          initialDetent="half"
          topReserved={TOP_RESERVED}
          title="Add polygon"
          minimized
          minimizedTab={{ icon: 'pentagon-outline', label: 'OBJ-1', detail: '3 PTS', spoken: 'OBJ-1, 3 points' }}
          onMinimizedChange={jest.fn()}
          onFrameChange={jest.fn()}>
          <Text>content</Text>
        </Panel>,
      );
      const tab = screen.getByLabelText('Show Add polygon, OBJ-1, 3 points');
      expect(tab).toHaveTextContent(/OBJ-1.*3 PTS/);
      // Read bottom to top, like a spine label.
      expect(StyleSheet.flatten(screen.getByTestId('menu-panel-tab-label').props.style).transform).toEqual([{ rotate: '-90deg' }]);
      expect(screen.getByText('3 PTS').props.className).toContain('text-accent');
      expect(tab.props.className).toContain('border-accent');
    });

    it('edges its content column with a left border just past the notch', async () => {
      const insets = jest.spyOn(SafeArea, 'useSafeAreaInsets').mockReturnValue({ top: 0, right: 59, bottom: 21, left: 59 });
      try {
        await render(drawer({ minimized: false }));
        const column = screen.getByTestId('menu-panel-column');
        expect(column.props.className).toContain('border-l');
        expect(StyleSheet.flatten(column.props.style).marginLeft).toBe(59);
      } finally {
        insets.mockReturnValue(INSETS);
      }
    });

    it('has no left border on the portrait sheet', async () => {
      await render(drawer({ minimized: false, landscape: false }));
      expect(screen.getByTestId('menu-panel-column').props.className ?? '').not.toContain('border-l');
    });

    it('keeps the floating button off the screen edge where there is no notch', async () => {
      await render(drawer({ minimized: true }));
      expect(StyleSheet.flatten(screen.getByTestId('menu-panel-tab-frame').props.style).left).toBe(4);
    });

  });

  describe('minimizing the portrait sheet', () => {
    const sheet = (props: { minimized: boolean; onMinimizedChange?: (m: boolean) => void; onFrameChange?: jest.Mock; landscape?: boolean }) => (
      <Panel
        landscape={props.landscape ?? false}
        detents={['peek', 'half', 'full']}
        initialDetent="half"
        topReserved={TOP_RESERVED}
        title="Add unit"
        minimized={props.minimized}
        minimizedTab={{ icon: 'account-group', label: 'HOS-1', detail: 'INF', spoken: 'HOS-1, infantry' }}
        onMinimizedChange={props.onMinimizedChange ?? jest.fn()}
        onFrameChange={props.onFrameChange ?? jest.fn()}>
        <Text>content</Text>
      </Panel>
    );

    it('has square corners and a full-width rail along its top edge that hides the sheet', async () => {
      const onMinimizedChange = jest.fn();
      await render(sheet({ minimized: false, onMinimizedChange }));
      const panel = screen.getByTestId('menu-panel');
      expect(panel.props.className).not.toMatch(/rounded/);
      const rail = screen.getByLabelText('Hide menu');
      expect(rail.props.testID).toBe('menu-panel-rail');
      expect(panel).toContainElement(rail);
      expect(rail.props.className).toContain('w-full');
      // As slim as the landscape rail, turned on its side.
      expect(StyleSheet.flatten(rail.props.style).height).toBe(16);
      expect(screen.queryByTestId('menu-panel-tab')).toBeNull();
      await fireEvent.press(rail);
      expect(onMinimizedChange).toHaveBeenCalledWith(true);
    });

    it('drags by a dotted grip under the rail', async () => {
      await render(sheet({ minimized: false }));
      expect(screen.getByTestId('menu-panel-handle')).toContainElement(screen.getByTestId('menu-panel-grip'));
    });

    it('while minimized, keeps the menu mounted and reports only the reopen bar along the bottom', async () => {
      const onMinimizedChange = jest.fn();
      const onFrameChange = jest.fn();
      await render(sheet({ minimized: true, onMinimizedChange, onFrameChange }));
      // The grid readouts sit on top of the bar, not where the sheet was.
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: minimizedBarSize(0) });
      expect(screen.getByText('content', { includeHiddenElements: true })).toBeTruthy();
      expect(screen.queryByText('content')).toBeNull();
      await fireEvent.press(screen.getByLabelText('Show Add unit, HOS-1, infantry'));
      expect(onMinimizedChange).toHaveBeenCalledWith(false);
    });

    it('lays the reopen bar along the very bottom, styled like the landscape tab but reading across', async () => {
      const insets = jest.spyOn(SafeArea, 'useSafeAreaInsets').mockReturnValue({ top: 47, right: 0, bottom: 34, left: 0 });
      try {
        const onFrameChange = jest.fn();
        await render(sheet({ minimized: true, onFrameChange }));
        const frame = StyleSheet.flatten(screen.getByTestId('menu-panel-tab-frame').props.style);
        // As wide as the grid dock above it.
        expect(frame).toMatchObject({ bottom: 34, left: 12, right: 12, height: MINIMIZED_BAR_HEIGHT });
        expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: minimizedBarSize(34) });
        const tab = screen.getByTestId('menu-panel-tab');
        expect(tab.props.className).toContain('rounded-xl');
        expect(tab.props.className).toContain('border-accent');
        expect(tab).toHaveTextContent(/HOS-1.*INF/);
        expect(StyleSheet.flatten(screen.getByTestId('menu-panel-tab-label').props.style)?.transform).toBeUndefined();
      } finally {
        insets.mockReturnValue(INSETS);
      }
    });

    it('stays minimized when the device turns from landscape to portrait', async () => {
      const onFrameChange = jest.fn();
      const { rerender } = await render(sheet({ minimized: true, landscape: true, onFrameChange }));
      expect(onFrameChange).toHaveBeenLastCalledWith(null);
      await rerender(sheet({ minimized: true, landscape: false, onFrameChange }));
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: minimizedBarSize(0) });
      expect(screen.getByLabelText('Show Add unit, HOS-1, infantry')).toBeTruthy();
      expect(screen.queryByText('content')).toBeNull();
    });

    it('reports its height again when restored', async () => {
      const onFrameChange = jest.fn();
      const { rerender } = await render(sheet({ minimized: true, onFrameChange }));
      await rerender(sheet({ minimized: false, onFrameChange }));
      await measure();
      expect(onFrameChange).toHaveBeenLastCalledWith({ side: 'bottom', size: detentHeights(metrics()).half });
    });
  });

  describe('scroll position per content', () => {
    const scrollTo = () => jest.mocked(ScrollView.prototype.scrollTo);
    const panel = (contentKey: object, restoreScrollY?: number, onScrollY = jest.fn()) => (
      <Panel landscape={false} detents={['half', 'full']} initialDetent="half" topReserved={TOP_RESERVED} onFrameChange={jest.fn()} contentKey={contentKey} restoreScrollY={restoreScrollY} onScrollY={onScrollY}>
        <Text>content</Text>
      </Panel>
    );
    const scrollView = () => screen.getByTestId('menu-panel-scroll');

    beforeEach(() => scrollTo().mockClear());

    it('reports where its content is scrolled to', async () => {
      const onScrollY = jest.fn();
      await render(panel({}, undefined, onScrollY));
      await fireEvent.scroll(scrollView(), { nativeEvent: { contentOffset: { x: 0, y: 300 } } });
      expect(onScrollY).toHaveBeenLastCalledWith(300);
    });

    it('casts a shadow under the header only while content is scrolled under it', async () => {
      await render(
        <Panel landscape detents={['full']} initialDetent="full" topReserved={TOP_RESERVED} onFrameChange={jest.fn()}>
          <MenuHeader title="Unit" />
          <Text>content</Text>
        </Panel>,
      );
      const shadow = () => StyleSheet.flatten(screen.getByTestId('menu-panel-header').props.style).boxShadow;
      expect(shadow()).toBeUndefined();
      await fireEvent.scroll(scrollView(), { nativeEvent: { contentOffset: { x: 0, y: 300 } } });
      expect(shadow()).toBe(HEADER_SHADOW);
      await fireEvent.scroll(scrollView(), { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
      expect(shadow()).toBeUndefined();
    });

    it('hides the header hairline once a scroll comes to rest at the top, even a fraction of a point below it', async () => {
      await render(
        <Panel landscape detents={['full']} initialDetent="full" topReserved={TOP_RESERVED} onFrameChange={jest.fn()}>
          <MenuHeader title="Unit" />
          <Text>content</Text>
        </Panel>,
      );
      const hairline = () => screen.getByTestId('menu-panel-hairline').props.className;
      await fireEvent.scroll(scrollView(), { nativeEvent: { contentOffset: { x: 0, y: 300 } } });
      expect(hairline()).not.toContain('opacity-0');
      await fireEvent.scroll(scrollView(), { nativeEvent: { contentOffset: { x: 0, y: 0.4 } } });
      expect(hairline()).toContain('opacity-0');
      // The throttle dropped the scroll back to the top: where the fling ends still clears it.
      await fireEvent.scroll(scrollView(), { nativeEvent: { contentOffset: { x: 0, y: 120 } } });
      await fireEvent(scrollView(), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
      expect(hairline()).toContain('opacity-0');
    });

    it('scrollToTop jumps to the top, clears the header hairline, and again once a still-open keyboard closes', async () => {
      function Top() {
        const scroll = useContext(PanelScrollContext);
        return <Text onPress={() => scroll?.scrollToTop()}>top</Text>;
      }
      let hideKeyboard = () => {};
      const visible = jest.spyOn(KeyboardController, 'isVisible').mockReturnValue(true);
      const listen = jest.spyOn(KeyboardEvents, 'addListener').mockImplementation((name, cb) => {
        if (name === 'keyboardDidHide') hideKeyboard = () => (cb as (e: unknown) => void)({});
        return { remove: () => {} } as ReturnType<typeof KeyboardEvents.addListener>;
      });
      try {
        await render(
          <Panel landscape detents={['full']} initialDetent="full" topReserved={TOP_RESERVED} onFrameChange={jest.fn()}>
            <MenuHeader title="Unit" />
            <Top />
          </Panel>,
        );
        await fireEvent.scroll(scrollView(), { nativeEvent: { contentOffset: { x: 0, y: 300 } } });
        expect(screen.getByTestId('menu-panel-hairline').props.className).not.toContain('opacity-0');
        await fireEvent.press(screen.getByText('top'));
        expect(scrollTo()).toHaveBeenLastCalledWith({ y: 0, animated: false });
        expect(screen.getByTestId('menu-panel-hairline').props.className).toContain('opacity-0');
        scrollTo().mockClear();
        await act(async () => hideKeyboard());
        expect(scrollTo()).toHaveBeenCalledWith({ y: 0, animated: false });
      } finally {
        listen.mockRestore();
        visible.mockRestore();
      }
    });

    it('starts new content at the top', async () => {
      const r = await render(panel({}));
      await r.rerender(panel({}));
      expect(scrollTo()).toHaveBeenLastCalledWith({ y: 0, animated: false });
    });

    it('returns to a remembered position once the content is long enough to reach it', async () => {
      const r = await render(panel({}));
      await r.rerender(panel({}, 300));
      await fireEvent(scrollView(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 400 } } });
      // The list is still loading: as far as it goes.
      await fireEvent(screen.getByTestId('menu-panel-content'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 500 } } });
      expect(scrollTo()).toHaveBeenLastCalledWith({ y: 100, animated: false });
      await fireEvent(screen.getByTestId('menu-panel-content'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 900 } } });
      expect(scrollTo()).toHaveBeenLastCalledWith({ y: 300, animated: false });
      // Reached: later growth leaves the user's scrolling alone.
      scrollTo().mockClear();
      await fireEvent(screen.getByTestId('menu-panel-content'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 1200 } } });
      expect(scrollTo()).not.toHaveBeenCalled();
    });
  });
});
