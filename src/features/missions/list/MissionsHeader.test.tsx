import { fireEvent, screen } from '@testing-library/react-native';
import { Keyboard, Text } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';

import { MissionsHeader, MissionsSortRow } from './MissionsHeader';

const mockRouter = { push: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const props = () => ({
  showControls: true,
  query: null as string | null,
  onQuery: jest.fn(),
  onNew: jest.fn(),
  extra: <Text>Seed 5k</Text>,
});

describe('MissionsHeader', () => {
  it('sits closer to the top in landscape', async () => {
    const portrait = await renderWithProviders(<MissionsHeader {...props()} />);
    expect(screen.getByTestId('missions-header').props.className).toMatch(/(^|\s)pt-4(\s|$)/);
    await portrait.unmount();
    await renderWithProviders(<MissionsHeader {...props()} landscape />);
    expect(screen.getByTestId('missions-header').props.className).toMatch(/(^|\s)pt-\[6px\](\s|$)/);
  });

  it('landscape: ☰ ends the row and opens the app menu; portrait has it in the account panel instead', async () => {
    const portrait = await renderWithProviders(<MissionsHeader {...props()} />);
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
    await portrait.unmount();
    await renderWithProviders(<MissionsHeader {...props()} landscape />);
    const labels = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
    expect(labels.at(-1)).toBe('Menu');
    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/menu');
  });


  // Search is the row's tallest control (48 pt): hiding it while searching must not shorten the row and pull MISSIONS
  // and New up.
  it('keeps the title row as tall as the buttons, searching or not', async () => {
    const idle = await renderWithProviders(<MissionsHeader {...props()} />);
    expect(screen.getByTestId('missions-header-row').props.className).toMatch(/(^|\s)min-h-11(\s|$)/);
    await idle.unmount();
    await renderWithProviders(<MissionsHeader {...props()} query="" />);
    expect(screen.queryByRole('button', { name: 'Search missions' })).toBeNull();
    expect(screen.getByTestId('missions-header-row').props.className).toMatch(/(^|\s)min-h-11(\s|$)/);
  });

  // Little of the screen shows above the keyboard while searching: a tap on the header (MISSIONS, the gaps) closes it.
  it('closes the keyboard when the header itself is tapped', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    try {
      await renderWithProviders(<MissionsHeader {...props()} query="" />);
      await fireEvent.press(screen.getByText('MISSIONS'));
      expect(dismiss).toHaveBeenCalledTimes(1);
    } finally {
      dismiss.mockRestore();
    }
  });

  it('fades search out in place while searching, so New stays where it is', async () => {
    await renderWithProviders(<MissionsHeader {...props()} query="" />);
    const slot = screen.getByTestId('missions-search-button', { includeHiddenElements: true });
    expect(slot.props.style).toMatchObject({ opacity: 0, transitionProperty: 'opacity' });
    expect(slot.props.pointerEvents).toBe('none');
  });

  it('closes the keyboard with the field when Cancel is pressed', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const onQuery = jest.fn();
    try {
      await renderWithProviders(<MissionsHeader {...props()} query="iron" onQuery={onQuery} />);
      await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
      expect(dismiss).toHaveBeenCalled();
      expect(onQuery).toHaveBeenCalledWith(null);
    } finally {
      dismiss.mockRestore();
    }
  });

  it('MISSIONS, search and New; the count is in the sort row, not by the title', async () => {
    const p = props();
    await renderWithProviders(<MissionsHeader {...p} />);
    expect(screen.getByText('MISSIONS')).toBeTruthy();
    expect(screen.getByTestId('missions-title-text')).toHaveTextContent(/^MISSIONS$/);
    await fireEvent.press(screen.getByRole('button', { name: 'Search missions' }));
    expect(p.onQuery).toHaveBeenCalledWith('');
    await fireEvent.press(screen.getByRole('button', { name: 'New mission' }));
    expect(p.onNew).toHaveBeenCalled();
  });

  it('keeps the dev button beside MISSIONS, outside the row that lines up the title text', async () => {
    await renderWithProviders(<MissionsHeader {...props()} />);
    expect(screen.getByTestId('missions-title-row')).toHaveTextContent(/MISSIONS.*Seed 5k/);
    // The wrench's icon glyph, or the blank left when it hides, would move the title: the dev button sits beside it.
    expect(screen.getByTestId('missions-title-text')).toHaveTextContent(/^MISSIONS$/);
  });

  it('ON THIS DEVICE with how many, and a sort button that toggles Recent and Oldest', async () => {
    const p = { onSort: jest.fn() };
    await renderWithProviders(<MissionsSortRow count={5} sort="recent" {...p} />);
    expect(screen.getByText('ON THIS DEVICE · 5')).toBeTruthy();
    expect(screen.getByLabelText('On this device, 5 missions')).toBeTruthy();
    expect(screen.getByText('Recent')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Sort: Recent' }));
    expect(p.onSort).toHaveBeenCalledWith('oldest');
  });

  it('sorted Oldest, the button says so and goes back to Recent', async () => {
    const p = { onSort: jest.fn() };
    await renderWithProviders(<MissionsSortRow count={1} sort="oldest" {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Sort: Oldest' }));
    expect(p.onSort).toHaveBeenCalledWith('recent');
  });

  it('while searching: the field and Cancel replace the sort row, and search hides', async () => {
    const p = props();
    await renderWithProviders(<MissionsHeader {...p} query="" />);
    expect(screen.getByLabelText('Search by name')).toBeTruthy();
    expect(screen.queryByText(/ON THIS DEVICE/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Search missions' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(p.onQuery).toHaveBeenCalledWith(null);
  });

  it('no missions: no count, no controls, no ON THIS DEVICE', async () => {
    await renderWithProviders(<MissionsHeader {...props()} showControls={false} />);
    expect(screen.getByText('MISSIONS')).toBeTruthy();
    expect(screen.queryByText(/ON THIS DEVICE/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'New mission' })).toBeNull();
  });
});
