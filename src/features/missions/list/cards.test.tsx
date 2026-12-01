import { fireEvent, screen, within } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';
import { useSyncConnection } from '@/stores/sync-connection';

import type { MissionSummary } from '../repository';
import { snapshotFile } from '../snapshot-files';
import { MissionCard } from './MissionCard';
import { MissionThumb } from './MissionThumb';

const NOW = 1_000_000_000;
const camera = { center: { lat: 38.8977, lon: -77.0365 }, zoom: 12, bearing: 0 };
const mission = (over: Partial<MissionSummary> = {}): MissionSummary => ({
  id: 'm1',
  name: 'FTIG',
  createdAt: 0,
  lastOpenedAt: NOW - 13 * 3_600_000,
  camera,
  snapshot: { uri: 'file:///docs/mission-snapshots/m1.jpg', takenAt: 7 },
  ...over,
});
const counts = { units: 6, points: 3, lines: 3, polygons: 1 };
const handlers = () => ({ onOpen: jest.fn(), onRename: jest.fn(), onDelete: jest.fn(), onOpenActions: jest.fn() });

// See MissionsScreen.test: the swipeable's worklet warning only appears under Jest.
const consoleError = console.error;
beforeAll(() => {
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('Some of the callbacks in the gesture are worklets')) return;
    consoleError(...args);
  });
});

describe('MissionCard', () => {
  it('shows the picture, opened time with grid square, and counts', async () => {
    const h = handlers();
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} {...h} />);
    expect(screen.getByText('FTIG')).toBeTruthy();
    expect(screen.getByText('13 h ago · 18S UJ')).toBeTruthy();
    expect(screen.getByText('18S UJ').props.className).toContain('font-mono-bold');
    expect(screen.getByLabelText('6 units · 3 points · 3 lines · 1 polygon')).toBeTruthy();
    expect(screen.getByTestId('mission-thumb')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Open FTIG'));
    expect(h.onOpen).toHaveBeenCalled();
  });

  it('shows the placeholder and the empty line for a never-opened empty mission', async () => {
    await renderWithProviders(
      <MissionCard mission={mission({ lastOpenedAt: null, camera: null, snapshot: null })} counts={{ units: 0, points: 0, lines: 0, polygons: 0 }} now={NOW} {...handlers()} />,
    );
    expect(screen.getByText('Never opened')).toBeTruthy();
    expect(screen.getByText('Empty — nothing plotted yet')).toBeTruthy();
    expect(screen.getByTestId('mission-thumb-placeholder')).toBeTruthy();
  });

  it('offers Rename and Delete as accessibility actions and swipe buttons', async () => {
    const h = handlers();
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} {...h} />);
    await fireEvent(screen.getByLabelText('Open FTIG'), 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    expect(h.onDelete).toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Edit FTIG'));
    expect(h.onRename).toHaveBeenCalled();
  });

  it('sits the card on an opaque backing, so Delete never shows through it as it dims under a press', async () => {
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    const backing = screen.getByTestId('mission-card-backing');
    expect(backing.props.className).toMatch(/\bbg-surface-sunken\b/);
    expect(within(backing).getByLabelText('Open FTIG').props.className).toContain('active:opacity-60');
  });
});

describe('MissionCard, sync mark', () => {
  it.each([
    ['synced', 'Synced'],
    ['waiting', 'Waiting to upload'],
    ['fixing', 'Needs fixing'],
  ] as const)('%s shows "%s" beside the counts', async (mark, text) => {
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} mark={mark} {...handlers()} />);
    expect(screen.getByLabelText(text)).toBeTruthy();
  });

  it('pulses Waiting to upload while connected (uploading now)', async () => {
    useSyncConnection.setState({ connected: true });
    try {
      await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} mark="waiting" {...handlers()} />);
      expect(screen.getByTestId('sync-mark-pulse')).toBeTruthy();
    } finally {
      useSyncConnection.setState({ connected: false });
    }
  });

  it('holds Waiting to upload still while offline', async () => {
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} mark="waiting" {...handlers()} />);
    expect(screen.getByLabelText('Waiting to upload')).toBeTruthy();
    expect(screen.queryByTestId('sync-mark-pulse')).toBeNull();
  });

  it('never pulses Synced or Needs fixing', async () => {
    useSyncConnection.setState({ connected: true });
    try {
      await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} mark="fixing" {...handlers()} />);
      expect(screen.queryByTestId('sync-mark-pulse')).toBeNull();
    } finally {
      useSyncConnection.setState({ connected: false });
    }
  });

  it('shows nothing without a mark (a file that does not sync)', async () => {
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} mark={null} {...handlers()} />);
    for (const text of ['Synced', 'Waiting to upload', 'Needs fixing']) expect(screen.queryByText(text)).toBeNull();
  });
});

describe('MissionCard, shared mark', () => {
  it('a shared mission the user owns: Shared · <n> and Owner, read out after the name', async () => {
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} shared={{ role: 'owner', members: 4 }} {...handlers()} />);
    const tag = screen.getByTestId('mission-card-shared');
    expect(within(tag).getByText('Shared · 4')).toBeTruthy();
    expect(within(tag).getByText('Owner')).toBeTruthy();
    expect(tag.props.accessibilityLabel).toBe("Shared mission, 4 members, you're the owner");
    expect(screen.getByLabelText('Open FTIG').props.accessibilityHint).toBe("Not started. Shared mission, 4 members, you're the owner");
  });

  it('a member: Member; last opened is read first', async () => {
    await renderWithProviders(<MissionCard lastOpened mission={mission()} counts={counts} now={NOW} shared={{ role: 'member', members: 2 }} {...handlers()} />);
    expect(within(screen.getByTestId('mission-card-shared')).getByText('Member')).toBeTruthy();
    expect(screen.getByText('Shared · 2')).toBeTruthy();
    expect(screen.getByLabelText('Open FTIG').props.accessibilityHint).toBe("Last opened. Not started. Shared mission, 2 members, you're a member");
  });

  it('a mission only on this phone: no mark', async () => {
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(screen.queryByTestId('mission-card-shared')).toBeNull();
    expect(screen.queryByText(/^Shared/)).toBeNull();
  });
});

describe('MissionCard, run tag', () => {
  it('a running mission: RUNNING in green, read out after the name', async () => {
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} run="running" shared={{ role: 'owner', members: 3 }} {...handlers()} />);
    const tag = screen.getByTestId('mission-card-run');
    expect(within(tag).getByText('Running')).toBeTruthy();
    expect(tag.props.className).toContain('border-success');
    expect(screen.getByLabelText('Open FTIG').props.accessibilityHint).toBe("Running. Shared mission, 3 members, you're the owner");
  });

  it('otherwise why not, muted: Not started (the default, a mission only on this phone), Ended, Stopped', async () => {
    const view = await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(within(screen.getByTestId('mission-card-run')).getByText('Not started')).toBeTruthy();
    expect(screen.getByTestId('mission-card-run').props.className).toContain('border-border');
    await view.unmount();
    for (const [run, text] of [['ended', 'Ended'], ['stopped', 'Stopped']] as const) {
      const card = await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} run={run} {...handlers()} />);
      expect(within(screen.getByTestId('mission-card-run')).getByText(text)).toBeTruthy();
      await card.unmount();
    }
  });
});

describe('MissionCard, last opened', () => {
  it('last opened: amber border, warm fill, LAST OPENED badge and amber chevron', async () => {
    await renderWithProviders(<MissionCard lastOpened mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(screen.getByText('Last opened')).toBeTruthy();
    expect(screen.getByTestId('mission-card-last-opened')).toBeTruthy();
    const card = screen.getByLabelText('Open FTIG');
    expect(card.props.className).toContain('border-accent');
    expect(card.props.className).toContain('bg-accent-selected');
    expect(card.props.className).not.toMatch(/(^|\s)border(\s|$)/);
    expect(screen.getByTestId('mission-card-last-opened').props.className).toContain('bg-accent-selected-tag');
    expect(card.props.accessibilityHint).toBe('Last opened. Not started');
  });

  it('plain card: no badge', async () => {
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(screen.queryByText('Last opened')).toBeNull();
    expect(screen.getByLabelText('Open FTIG').props.className).toContain('border-border-subtle');
    expect(screen.getByLabelText('Open FTIG').props.className).toMatch(/\bbg-surface(?!-)/);
  });
});

describe('MissionThumb', () => {
  it('renders from the picture path built from the mission and when it was taken, not the stored absolute uri', async () => {
    // An app update or reinstall can move the iOS container: the stored path goes stale.
    const snapshot = { uri: 'file:///var/old-container/Documents/mission-snapshots/m1.jpg', takenAt: 7 };
    await renderWithProviders(<MissionThumb missionId="m1" snapshot={snapshot} className="h-10 w-10" iconSize={16} />);
    // expo-image hands the native view an array of sources.
    expect([screen.getByTestId('mission-thumb').props.source].flat()[0]).toMatchObject({ uri: snapshotFile('m1', 7).uri });
    expect(snapshotFile('m1', 7).uri).toMatch(/mission-snapshots\/m1-7\.jpg$/);
  });

  it('falls back to the placeholder when the picture fails to load', async () => {
    await renderWithProviders(<MissionThumb missionId="m1" snapshot={{ uri: 'file:///x.jpg', takenAt: 7 }} className="h-10 w-10" iconSize={16} />);
    await fireEvent(screen.getByTestId('mission-thumb'), 'error', { nativeEvent: { error: 'missing' } });
    expect(screen.queryByTestId('mission-thumb')).toBeNull();
    expect(screen.getByTestId('mission-thumb-placeholder')).toBeTruthy();
  });
});
