import { fireEvent, screen, within } from '@testing-library/react-native';
import Constants from 'expo-constants';
import { Linking, ScrollView, StyleSheet } from 'react-native';
import * as SafeArea from 'react-native-safe-area-context';

import { SETTINGS_HELP } from '@/features/menus/menus/settings-help';
import { AVERAGE_HELP } from '@/features/location/average-help';
import { OVERLAYS_HELP } from '@/features/overlays/overlays-help';
import { TOOLBAR_HELP } from '@/features/toolbar/toolbar-help';

import { renderWithProviders } from '@/test-utils/render';
import { themeColors } from '@/theme/tokens';
import { VALUE_COLOR_GUIDE } from '@/theme/value-colors';

import { IDENTITY_HELP, ITEMS_HELP, LOCATIONS_HELP, MAP_HELP, MISSIONS_HELP } from './about-help';
import { ABOUT_CONTENTS, AboutScreen } from './AboutScreen';


const PORTRAIT = { width: 393, height: 852, scale: 3, fontScale: 1 };
const LANDSCAPE = { width: 852, height: 393, scale: 3, fontScale: 1 };
let mockDims = PORTRAIT;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

afterEach(() => {
  jest.restoreAllMocks();
  mockDims = PORTRAIT;
});

describe('LOCATIONS_HELP', () => {
  it('describes teammates as their role symbol; the background shows in the Team menu, not on the marker', () => {
    expect(LOCATIONS_HELP.find((h) => h.title === 'The markers')?.help).toBe(
      'Each teammate shows as the symbol for their role, with the leader mark if they lead. The cone shows the direction they face, or the direction they are moving when they share from the background (no cone when they are still); the Team menu says which. A marker with no update for over a minute is dimmed, shows its age and has no cone.',
    );
  });
});

describe('AboutScreen', () => {
  it('lists every section at the top, in page order, and a tap scrolls to it', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    await renderWithProviders(<AboutScreen />);
    const titles = ABOUT_CONTENTS.map((c) => c.title);
    const shown = screen.getAllByRole('header').map((h) => h.props.accessibilityLabel).filter((t) => titles.includes(t));
    expect(shown).toEqual(titles);
    // Each heading carries its number from the contents.
    ABOUT_CONTENTS.forEach((c, i) => {
      const number = String(i + 1).padStart(2, '0');
      expect(screen.getByTestId(`contents-${c.id}`)).toHaveTextContent(number, { exact: false });
      expect(screen.getByRole('header', { name: c.title })).toHaveTextContent(`${number}  ${c.title}`);
    });
    // Each section's title row and its layout box share the title text's parent.
    let section = screen.getByRole('header', { name: 'Missions' });
    while (!section.props.onLayout) section = section.parent!;
    await fireEvent(section, 'layout', { nativeEvent: { layout: { x: 0, y: 1234, width: 300, height: 200 } } });
    await fireEvent.press(screen.getByTestId('contents-missions'));
    expect(scrollTo).toHaveBeenCalledWith({ y: 1234, animated: true });
  });

  it('explains the map screen, working with items and missions', async () => {
    await renderWithProviders(<AboutScreen />);
    for (const name of ['The map screen', 'Working with items', 'Missions']) expect(screen.getByRole('header', { name })).toBeTruthy();
    for (const [prefix, items] of [['map-help', MAP_HELP], ['items-help', ITEMS_HELP], ['missions-help', MISSIONS_HELP]] as const) {
      for (const h of items) expect(screen.getByTestId(`${prefix}-${h.title}`)).toHaveTextContent(h.help, { exact: false });
    }
  });

  it('explains callsign and rank per mission, after Missions', async () => {
    await renderWithProviders(<AboutScreen />);
    const ids = ABOUT_CONTENTS.map((c) => c.id);
    expect(ids.indexOf('identity')).toBe(ids.indexOf('missions') + 1);
    expect(ABOUT_CONTENTS[ids.indexOf('identity')]).toMatchObject({ title: 'Callsign, rank and role', summary: 'Your defaults, and a different callsign, rank or role in each mission' });
    expect(screen.getByRole('header', { name: 'Callsign, rank and role' })).toBeTruthy();
    expect(IDENTITY_HELP.map((h) => h.title)).toEqual(['Your defaults', 'Per mission', 'Unique in a mission', 'In Activity']);
    // Edit sits in the open on Team, not in a menu.
    expect(IDENTITY_HELP.find((h) => h.title === 'Per mission')?.help).toBe(
      "A mission can have its own: tap Edit under Mission callsign, rank and role on its Team screen. Only that mission's team sees them, and your role sets the symbol they see you as. Leave callsign and rank empty to use your defaults.",
    );
    for (const h of IDENTITY_HELP) expect(screen.getByTestId(`identity-help-${h.title}`)).toHaveTextContent(h.help, { exact: false });
  });

  it('explains overlays: what they are, Base, showing and hiding, adding items, managing them', async () => {
    await renderWithProviders(<AboutScreen />);
    expect(screen.getByRole('header', { name: 'Overlays' })).toBeTruthy();
    for (const h of OVERLAYS_HELP) expect(screen.getByTestId(`overlay-help-${h.title}`)).toHaveTextContent(h.help, { exact: false });
  });

  it('explains Average mode: what it does, how long, the display, moving, the fixes and its orange', async () => {
    await renderWithProviders(<AboutScreen />);
    // The section title (with its number), its contents row and the color guide's orange row.
    expect(screen.getByRole('header', { name: 'Average mode' })).toBeTruthy();
    expect(screen.getAllByText('Average mode')).toHaveLength(2);
    expect(screen.getByTestId('about-average')).toBeTruthy();
    expect(AVERAGE_HELP).toHaveLength(6);
    for (const h of AVERAGE_HELP) expect(screen.getByTestId(`average-help-${h.title}`)).toHaveTextContent(h.help, { exact: false });
  });

  it('explains the value colors, each sample drawn in its own color', async () => {
    await renderWithProviders(<AboutScreen />);
    expect(screen.getByRole('header', { name: 'Reading the colors' })).toBeTruthy();
    const colors = themeColors('dark');
    for (const g of VALUE_COLOR_GUIDE) {
      expect(screen.getByTestId(`color-help-${g.name}`)).toHaveTextContent(g.help, { exact: false });
      expect(screen.getByTestId(`color-sample-${g.name}`)).toHaveStyle({ color: colors[g.token] });
    }
    // The guide's colors are the ones the readouts use.
    expect(VALUE_COLOR_GUIDE.map((g) => g.token)).toEqual(['friendly', 'text', 'value-distance', 'value-bearing', 'value-altitude', 'value-accuracy', 'averaged']);
  });

  it('shows the identity card: amber mark, RTAP, tagline, builders and version', async () => {
    await renderWithProviders(<AboutScreen />);
    const card = screen.getByTestId('about-identity');
    expect(screen.getByText('RTAP').props.className).toContain('text-accent');
    expect(card).toHaveTextContent(/RTAP.*Realtime Team Awareness Platform.*Built by military and geospatial professionals\..*Version/);
    expect(screen.getByText(`Version ${Constants.expoConfig?.version ?? '—'}`)).toBeTruthy();
    // Which code the phone runs: what shipped in the store build, or an over-the-air update.
    expect(screen.getByTestId('about-update')).toHaveTextContent(/built-in|update /);
    // The real app icon, not a stand-in glyph.
    expect(screen.getByTestId('about-app-icon').props.source).toBeTruthy();
    expect(screen.queryByTestId('about-mark')).toBeNull();
    expect(screen.getByText(/Mapbox/)).toBeTruthy();
  });

  it('credits Eratas Software LLC at the bottom, above the map and symbol credits', async () => {
    await renderWithProviders(<AboutScreen />);
    expect(screen.getByTestId('about-built-by')).toHaveTextContent('Built by Eratas Software LLC');
    expect(screen.getByTestId('about-identity')).not.toHaveTextContent(/Eratas/);
  });

  it('opens eratas.dev in the browser from the link under the credit', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await renderWithProviders(<AboutScreen />);
    const link = screen.getByRole('link', { name: 'eratas.dev, opens in your browser' });
    expect(link).toHaveTextContent(/^eratas\.dev/);
    await fireEvent.press(link);
    expect(open).toHaveBeenCalledWith('https://eratas.dev');
  });

  it('warns that it is for training and simulation only', async () => {
    await renderWithProviders(<AboutScreen />);
    expect(screen.getByTestId('about-warning')).toHaveTextContent(/Training & simulation only.*Not for real-world military use or targeting\./i);
  });

  it('opens the toolbar guide with the two ways to place anything', async () => {
    await renderWithProviders(<AboutScreen />);
    expect(screen.getByRole('header', { name: 'Toolbar guide' })).toBeTruthy();
    expect(screen.getByTestId('about-tip')).toHaveTextContent(
      'Two ways to place anything: tap the map, or line up the crosshair and press CTR for precision.',
    );
    expect(screen.getByText('CTR').props.className).toContain('text-accent');
  });

  it("is a page like Account and Team: the topographic backdrop, Back and ABOUT pinned, a line once it scrolls", async () => {
    await renderWithProviders(<AboutScreen />);
    const top = within(screen.getByTestId('about-top'));
    expect(top.getByRole('header', { name: 'ABOUT' })).toBeTruthy();
    expect(screen.getByTestId('auth-contours')).toBeTruthy();
    expect(within(screen.getByTestId('about-scroll')).queryByTestId('about-top')).toBeNull();
    expect(screen.getByTestId('about-top-divider').props.className).toContain('bg-transparent');
    await fireEvent.scroll(screen.getByTestId('about-scroll'), {
      nativeEvent: { contentOffset: { x: 0, y: 40 }, contentSize: { width: 393, height: 4000 }, layoutMeasurement: { width: 393, height: 700 } },
    });
    expect(screen.getByTestId('about-top-divider').props.className).toContain('bg-border-subtle');
    await fireEvent.press(top.getByRole('button', { name: 'Back' }));
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('landscape: the bar pinned on the left over the app info, warning and contents; the guide on the right', async () => {
    mockDims = LANDSCAPE;
    jest.spyOn(SafeArea, 'useSafeAreaInsets').mockReturnValue({ top: 0, right: 47, bottom: 21, left: 59 });
    await renderWithProviders(<AboutScreen />);
    expect(within(screen.getByTestId('about-top')).getByRole('header', { name: 'ABOUT' })).toBeTruthy();
    const side = within(screen.getByTestId('about-side-scroll'));
    expect(side.getByTestId('about-identity')).toBeTruthy();
    expect(side.getByTestId('about-warning')).toBeTruthy();
    expect(side.getByTestId('about-contents')).toBeTruthy();
    const guide = within(screen.getByTestId('about-scroll'));
    expect(guide.getByTestId('about-tip')).toBeTruthy();
    expect(guide.queryByTestId('about-contents')).toBeNull();
    // The guide clears the notch side and the home indicator.
    const content = StyleSheet.flatten(screen.getByTestId('about-scroll').props.contentContainerStyle);
    expect(content.paddingRight).toBe(47 + 16);
    expect(content.paddingBottom).toBe(21 + 24);
  });

  it('lists every toolbar button under its group, with its icon tile, name and help', async () => {
    await renderWithProviders(<AboutScreen />);
    for (const title of ['Plot on the map', 'Read the map', 'App']) expect(screen.getByText(title)).toBeTruthy();
    for (const h of TOOLBAR_HELP) {
      const row = screen.getByTestId(`help-${h.label}`);
      expect(row).toHaveTextContent(new RegExp(`${h.label}.*${h.help.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
      expect(screen.getByTestId(`help-${h.label}`).parent).toBeTruthy();
    }
    // Every tile icon uses the same color (PLOT is no longer amber).
    const plotIcon = screen.getByTestId('help-icon-PLOT');
    const unitIcon = screen.getByTestId('help-icon-UNIT');
    expect(StyleSheet.flatten(plotIcon.props.style).color).toBe(StyleSheet.flatten(unitIcon.props.style).color);
  });

  it('keeps its content inside the safe area and scrolls under the pinned bar', async () => {
    jest.spyOn(SafeArea, 'useSafeAreaInsets').mockReturnValue({ top: 59, right: 0, bottom: 34, left: 0 });
    await renderWithProviders(<AboutScreen />);
    const content = StyleSheet.flatten(screen.getByTestId('about-scroll').props.contentContainerStyle);
    expect(content.paddingLeft).toBe(16);
    expect(content.paddingRight).toBe(16);
    expect(content.paddingBottom).toBe(34 + 24);
    // The bar above already sits below the status bar, so the content does not add the top inset.
    expect(content.paddingTop).toBe(16);
  });

  it('explains every setting after the toolbar guide: its name, choices and what it does', async () => {
    await renderWithProviders(<AboutScreen />);
    expect(screen.getByRole('header', { name: 'Settings guide' })).toBeTruthy();
    for (const h of SETTINGS_HELP) {
      const row = screen.getByTestId(`setting-help-${h.name}`);
      expect(row).toHaveTextContent(h.name, { exact: false });
      expect(row).toHaveTextContent(h.help, { exact: false });
      if (h.choices) expect(row).toHaveTextContent(h.choices, { exact: false });
    }
    const headers = screen.getAllByRole('header').map((el) => (el.props.accessibilityLabel ?? el.props.children) as string);
    expect(headers.indexOf('Settings guide')).toBeGreaterThan(headers.indexOf('App'));
  });
});
