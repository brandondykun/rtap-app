import { fireEvent, screen, within } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';
import { useSyncConnection } from '@/stores/sync-connection';

import type { MissionSummary } from '../repository';
import { snapshotFile } from '../snapshot-files';
import { MissionCard, type CardShare } from './MissionCard';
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
  it('one only on this device: the picture, when it was opened (no grid zone, no run tag) and its counts', async () => {
    const h = handlers();
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} {...h} />);
    expect(screen.getByText('FTIG')).toBeTruthy();
    expect(screen.getByText('Opened 13 h ago')).toBeTruthy();
    expect(screen.queryByText(/18S UJ/)).toBeNull();
    expect(screen.queryByTestId('mission-card-run')).toBeNull();
    expect(screen.queryByTestId('mission-card-members')).toBeNull();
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
  it('synced: nothing (shared missions are synced as a rule)', async () => {
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} mark="synced" {...handlers()} />);
    expect(screen.queryByText('Synced')).toBeNull();
  });

  it.each([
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

  it('never pulses Needs fixing', async () => {
    useSyncConnection.setState({ connected: true });
    try {
      await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} mark="fixing" {...handlers()} />);
      expect(screen.queryByTestId('sync-mark-pulse')).toBeNull();
    } finally {
      useSyncConnection.setState({ connected: false });
    }
  });
});

const HOUR = 3_600_000;
const share = (over: Partial<CardShare> = {}): CardShare => ({ host: null, members: 6, seats: 9, run: 'running', at: NOW - 39 * 60_000, ...over });

describe('MissionCard, hosting and joined', () => {
  it('hosting: You host · 6/9 members, RUNNING and when it started, read out after the name', async () => {
    await renderWithProviders(<MissionCard kind="hosting" share={share()} mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(within(screen.getByTestId('mission-card-members')).getByText(/You host/)).toBeTruthy();
    expect(screen.getByTestId('mission-card-seats').props.children).toBe('6/9');
    expect(screen.getByTestId('mission-card-seats').props.className).not.toContain('text-accent');
    expect(within(screen.getByTestId('mission-card-run')).getByText('Running')).toBeTruthy();
    expect(screen.getByText('39 min ago')).toBeTruthy();
    expect(screen.queryByText(/Opened/)).toBeNull();
    expect(screen.getByLabelText('Open FTIG').props.accessibilityHint).toBe('You host, 6 of 9 members. Running, 39 min ago');
  });

  it('joined: the host by callsign; a full mission\'s count in amber', async () => {
    await renderWithProviders(<MissionCard kind="joined" share={share({ host: 'VIPER 1', members: 9 })} mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(screen.getByText('VIPER 1').props.className).toContain('font-mono-bold');
    expect(screen.getByTestId('mission-card-seats').props.className).toContain('text-accent');
    expect(screen.getByLabelText('Open FTIG').props.accessibilityHint).toBe('Host VIPER 1, 9 of 9 members, full. Running, 39 min ago');
  });

  it('no seats known: just its members', async () => {
    await renderWithProviders(<MissionCard kind="joined" share={share({ host: 'GHOST', members: 4, seats: null })} mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(screen.getByTestId('mission-card-seats').props.children).toBe('4');
  });

  it('ended: who ended it and when', async () => {
    const view = await renderWithProviders(<MissionCard kind="hosting" share={share({ run: 'ended', at: NOW - 7 * HOUR })} mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(screen.getByText('By you · 7 h ago')).toBeTruthy();
    expect(screen.getByTestId('mission-card-run').props.className).toContain('border-border');
    await view.unmount();
    await renderWithProviders(<MissionCard kind="joined" share={share({ host: 'GHOST', run: 'ended', at: NOW - 7 * HOUR })} mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(screen.getByText('By its host · 7 h ago')).toBeTruthy();
  });

  it('stopped: in red, undimmed with its chevron; why when its Op Pass ran out', async () => {
    const view = await renderWithProviders(<MissionCard kind="joined" share={share({ host: 'GHOST', run: 'stopped', at: NOW - 48 * HOUR })} mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    const tag = screen.getByTestId('mission-card-run');
    expect(within(tag).getByText('Stopped')).toBeTruthy();
    expect(tag.props.className).toContain('border-danger');
    expect(screen.getByText('2 d ago')).toBeTruthy();
    expect(screen.getByTestId('mission-card-thumb').props.className).toBeUndefined();
    await view.unmount();
    await renderWithProviders(<MissionCard kind="hosting" share={share({ run: 'stopped', at: NOW - HOUR, passRanOut: true })} mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(screen.getByText('Op Pass ran out · 1 h ago')).toBeTruthy();
  });

  it('shared but never started: NOT STARTED and when it was opened', async () => {
    await renderWithProviders(<MissionCard kind="hosting" share={share({ members: 1, run: 'not_started', at: null })} mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(within(screen.getByTestId('mission-card-run')).getByText('Not started')).toBeTruthy();
    expect(screen.getByText('Opened 13 h ago')).toBeTruthy();
    expect(screen.getByTestId('mission-card-seats').props.children).toBe('1/9');
  });
});

describe('MissionCard, last opened', () => {
  it('last opened: amber border, warm fill, LAST badge and amber chevron', async () => {
    await renderWithProviders(<MissionCard lastOpened mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(screen.getByText('Last')).toBeTruthy();
    expect(screen.getByTestId('mission-card-last-opened')).toBeTruthy();
    const card = screen.getByLabelText('Open FTIG');
    expect(card.props.className).toContain('border-accent');
    expect(card.props.className).toContain('bg-accent-selected');
    expect(card.props.className).not.toMatch(/(^|\s)border(\s|$)/);
    expect(screen.getByTestId('mission-card-last-opened').props.className).toContain('bg-accent-selected-tag');
    expect(card.props.accessibilityHint).toBe('Last opened');
  });

  it('plain card: no badge', async () => {
    await renderWithProviders(<MissionCard mission={mission()} counts={counts} now={NOW} {...handlers()} />);
    expect(screen.queryByText('Last')).toBeNull();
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
