import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';

import * as historyRepository from '@/features/history/repository';
import { MenuHost } from '@/features/menus/MenuHost';
import type { components } from '@/lib/api/schema';
import type { AppDb } from '@/lib/db/app-db';
import { insertRows } from '@/lib/db/insert-rows';
import { makeTestContext } from '@/lib/db/test-database';
import { recordProblems, RESTORE_REFUSED } from '@/lib/sync/problems';
import { restoreOriginals } from '@/lib/sync/first-copy';
import { emptyUploadQueue, switchToSynced, shareAllMissions } from '@/lib/sync/test-fixtures';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { INITIAL_DRAFT, useDraft } from '@/stores/draft';
import { INITIAL_MENU, useMenu } from '@/stores/menu';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts } from '@/stores/phone-accounts';
import { useProfile } from '@/stores/profile';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { renderWithProviders } from '@/test-utils/render';
import { themeColors } from '@/theme/tokens';

import { useSyncConnection } from '@/stores/sync-connection';

import { waitingLine } from './ActivityMenu';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));

const M1 = 'm1';
const item = (id: string, name: string, over: Record<string, string | number | null> = {}) => ({
  id,
  mission_id: M1,
  kind: 'point',
  geometry: '{"type":"Point","coordinates":[-77.0365,38.8977]}',
  sidc: null,
  name,
  created_at: 1,
  updated_at: 1,
  ...over,
});
const LINE = '{"type":"LineString","coordinates":[[-77.03,38.89],[-77.02,38.9]]}';
const tooLong = (rowId: string, table = 'map_items') => ({ rowId, table, missionId: M1, code: 'too_long', field: 'name', detail: null, createdAt: 5 });

beforeEach(() => {
  useMenu.setState(INITIAL_MENU);
  useDraft.setState(INITIAL_DRAFT);
  useSettings.setState(DEFAULT_SETTINGS);
  useAccount.setState(DEFAULT_ACCOUNT);
  useSyncConnection.setState({ connected: false });
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
});

/** A file with mission One, everything in it uploaded. */
async function file(synced: boolean) {
  const ctx = makeTestContext({ synced });
  await insertRows(ctx.db, 'missions', [{ id: M1, name: 'One', created_at: 1, updated_at: 1 }]);
  if (synced) await emptyUploadQueue(ctx.db);
  return ctx;
}

async function openActivity(ctx: ReturnType<typeof makeTestContext>) {
  await renderWithProviders(<MenuHost landscape={false} missionId={M1} />, ctx);
  await act(async () => useMenu.getState().openMenu('activity', {}));
  await screen.findByText('Activity');
}

describe('ActivityMenu', () => {
  it('says everything is synced when nothing waits or needs fixing', async () => {
    syncingAccount();
    await openActivity(await file(true));
    expect(await screen.findByLabelText('Everything is synced')).toBeTruthy();
    expect(screen.queryByTestId('menu-section-Needs fixing')).toBeNull();
    expect(screen.queryByTestId('activity-waiting-summary')).toBeNull();
  });

  it('on a file that does not sync, signed out: says the mission stays on this device, and how to share it', async () => {
    await openActivity(await file(false));
    expect(await screen.findByText('This mission stays on this device. Sign in, then Start sharing to bring your team in.')).toBeTruthy();
    expect(screen.getByLabelText('Not shared')).toBeTruthy();
  });

  it('signed in before confirming the email: says to confirm it', async () => {
    useAccount.setState({ user: { ...subscribed('a'), email_confirmed: false } });
    usePhoneAccounts.setState({ accounts: [{ userId: 'a', publicId: 'PUB-a', callsign: '', email: 'a@test', file: 'a.db' }], openUserId: 'a' });
    await openActivity(await file(false));
    expect(await screen.findByText('This mission stays on this device. Confirm your email, then Start sharing to bring your team in.')).toBeTruthy();
  });

  it('signed in, a personal mission: says it stays on this device until it is started', async () => {
    syncingAccount();
    await openActivity(await file(false));
    expect(await screen.findByText('This mission stays on this device. Start sharing to bring your team in.')).toBeTruthy();
  });

  it('lists what needs fixing (what happened and the fix) and counts what waits', async () => {
    syncingAccount();
    const ctx = await file(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha'), item('u2', 'Bravo'), item('u3', 'Charlie'), item('l1', 'PL Red', { kind: 'line', geometry: LINE })]);
    await insertRows(ctx.db, 'overlays', [{ id: 'o1', mission_id: M1, name: 'Phase 1', sort_order: 0, created_at: 1, updated_at: 1 }]);
    await recordProblems(ctx.db, [tooLong('u1')]);
    await openActivity(ctx);

    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    expect(fixing.getByText('Alpha')).toBeTruthy();
    expect(fixing.getByText('The unit "Alpha" in "One" has a name that\'s too long.')).toBeTruthy();
    expect(fixing.getByText('Shorten its name to sync it.')).toBeTruthy();

    // Alpha counts once, under Needs fixing; Bravo, Charlie, PL Red and the overlay Phase 1 wait. No list of them: their
    // changes are marked in Recent changes.
    expect(within(screen.getByTestId('activity-waiting-summary')).getByText('Not connected.')).toBeTruthy();
    expect(within(screen.getByTestId('activity-waiting-summary')).getByText("4 changes will upload when you're back online.")).toBeTruthy();
    expect(screen.queryByTestId('menu-section-Waiting to upload')).toBeNull();
    // Needs fixing beats waiting in the header's badge.
    expect(screen.getByTestId('menu-header-status').props.accessibilityLabel).toBe('Needs fixing');
    expect(screen.queryByLabelText('Everything is synced')).toBeNull();
  });

  it("opens a row's item over Activity, with Back returning to it", async () => {
    const ctx = await file(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await recordProblems(ctx.db, [tooLong('u1')]);
    await openActivity(ctx);
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    await fireEvent.press(fixing.getByRole('button', { name: 'Alpha' }));
    expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['activity', 'unit.edit']);
    await fireEvent.press(await screen.findByLabelText('Back'));
    await waitFor(() => expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['activity']));
    expect(await screen.findByTestId('menu-section-Needs fixing')).toBeTruthy();
  });

  it('counts deletions waiting to upload as changes', async () => {
    syncingAccount();
    const ctx = await file(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await insertRows(ctx.db, 'overlays', [{ id: 'o1', mission_id: M1, name: 'Phase 1', sort_order: 0, created_at: 1, updated_at: 1 }]);
    await insertRows(ctx.db, 'map_item_overlays', [{ id: 'k1', mission_id: M1, map_item_id: 'u1', overlay_id: 'o1', created_at: 1 }]);
    await emptyUploadQueue(ctx.db);
    for (const [table, id] of [['map_item_overlays', 'k1'], ['overlays', 'o1'], ['map_items', 'u1']]) await ctx.db.execute(`DELETE FROM ${table} WHERE id = ?`, [id]);
    await openActivity(ctx);
    expect(within(await screen.findByTestId('activity-waiting-summary')).getByText("3 changes will upload when you're back online.")).toBeTruthy();
  });

  it("tells screen readers a problem's fix as well as what happened", async () => {
    const ctx = await file(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await recordProblems(ctx.db, [tooLong('u1'), { ...tooLong('m1', 'missions'), code: 'row_deleted', field: null }]);
    await openActivity(ctx);
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    expect(fixing.getByRole('button', { name: 'Alpha' }).props.accessibilityHint).toBe('The unit "Alpha" in "One" has a name that\'s too long. Shorten its name to sync it.');
    expect(fixing.getByLabelText('One').props.accessibilityHint).toBe('Your change to "One" wasn\'t saved: someone deleted it. Add it again if you still need it.');
  });

  it('dismisses a refused change: its problem is forgotten', async () => {
    syncingAccount();
    const ctx = await file(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await emptyUploadQueue(ctx.db);
    await recordProblems(ctx.db, [{ ...tooLong('u1'), code: 'row_deleted', field: null }]);
    await openActivity(ctx);
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));

    await fireEvent.press(fixing.getByRole('button', { name: 'Dismiss Alpha' }));

    await waitFor(() => expect(screen.queryByTestId('menu-section-Needs fixing')).toBeNull());
    expect(await ctx.db.getAll('SELECT id FROM sync_problems')).toEqual([]);
    // The header's badge no longer says Needs fixing.
    expect(screen.queryByLabelText('Needs fixing')).toBeNull();
    expect(await screen.findByLabelText('Everything is synced')).toBeTruthy();
  });

  it('a problem whose item no longer exists has nothing to open, but can be dismissed', async () => {
    const ctx = await file(true);
    await recordProblems(ctx.db, [{ ...tooLong('gone'), code: 'row_deleted', field: null }]);
    await openActivity(ctx);
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    expect(fixing.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Dismiss Unit']);
  });

  it('shows each row to fix as a card: a count by the label, a red mark on its icon, the unit in its color; Recent changes named on its first day', async () => {
    syncingAccount();
    const ctx = await file(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'HOS-4', { kind: 'unit', sidc: '10061000001211000000' })]);
    await recordProblems(ctx.db, [tooLong('u1'), { ...tooLong('r1', 'missions'), code: RESTORE_REFUSED, field: null }]);
    await deviceLog(ctx.db, [{ subjectId: 'u1', name: 'HOS-4', at: Date.now() - MIN }]);
    await openActivity(ctx);

    const section = await screen.findByTestId('menu-section-Needs fixing');
    expect(screen.getByLabelText('Needs fixing, 2')).toBeTruthy();
    expect(within(screen.getByTestId('needs-fixing-count')).getByText('2')).toBeTruthy();
    const cards = within(section).getAllByTestId('fixing-card');
    expect(cards).toHaveLength(2);
    const [unit, restored] = [cards.find((c) => within(c).queryByText('HOS-4'))!, cards.find((c) => !within(c).queryByText('HOS-4'))!];
    // The row to fix is marked; the one that tries again by itself isn't.
    expect(within(unit).getByTestId('fixing-card-mark')).toBeTruthy();
    expect(within(restored).queryByTestId('fixing-card-mark')).toBeNull();
    // A hostile unit's icon in the hostile color, as on the map.
    type Node = { props?: Record<string, unknown>; children?: (Node | string)[] };
    // The icon font draws its glyph as text, colored by its style.
    const colorsIn = (n: Node | string): unknown[] =>
      typeof n === 'string' ? [] : [StyleSheet.flatten(n.props?.style as StyleProp<TextStyle>)?.color, ...(n.children ?? []).flatMap(colorsIn)];
    expect(colorsIn(unit as unknown as Node)).toContain(themeColors('dark').hostile);

    expect(await screen.findByText('Recent changes · Today')).toBeTruthy();
  });

  it('a restored copy refused again offers Try again, not Got it or Dismiss: it comes back and uploads, its problem kept until then', async () => {
    syncingAccount();
    const ctx = makeTestContext();
    await insertRows(ctx.db, 'missions', [{ id: M1, name: 'One', created_at: 1, updated_at: 1 }]);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await switchToSynced(ctx.db);
    await shareAllMissions(ctx.db);
    await emptyUploadQueue(ctx.db);
    // Refused, restored, and refused again: the copy is taken off the phone.
    await ctx.db.execute('DELETE FROM map_items WHERE id = ?', ['u1']);
    await emptyUploadQueue(ctx.db);
    const copy = (await restoreOriginals(ctx.db, ['u1'])).get('u1')!;
    await emptyUploadQueue(ctx.db);
    await ctx.db.execute('DELETE FROM ps_data__synced_map_items WHERE id = ?', [copy]);
    await recordProblems(ctx.db, [{ ...tooLong(copy), code: RESTORE_REFUSED, field: null }]);
    await openActivity({ ...ctx, synced: true });
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    expect(fixing.getByText("Tap Try again. If it still doesn't sync, we've been told and an update will fix it.")).toBeTruthy();
    expect(fixing.queryByRole('button', { name: /^Dismiss/ })).toBeNull();
    expect(fixing.queryByRole('button', { name: /^Got it/ })).toBeNull();

    await fireEvent.press(fixing.getByRole('button', { name: /^Try again/ }));

    // Back, under a new id, and waiting to upload: no longer listed to fix.
    await waitFor(() => expect(screen.queryByTestId('menu-section-Needs fixing')).toBeNull());
    const again = (await ctx.db.getOptional<{ id: string }>('SELECT id FROM sync_restored_rows WHERE restored_from = ?', ['u1']))!.id;
    expect(await ctx.db.getOptional('SELECT id FROM map_items WHERE id = ?', [again])).not.toBeNull();
    // Kept on the new copy until it uploads, so a second refusal still shows.
    expect(await ctx.db.getAll('SELECT id, code FROM sync_problems')).toEqual([{ id: again, code: RESTORE_REFUSED }]);
  });

  it('a problem on a restored copy whose mission still has originals cannot be dismissed, whatever its code', async () => {
    const ctx = makeTestContext();
    await insertRows(ctx.db, 'missions', [{ id: M1, name: 'One', created_at: 1, updated_at: 1 }]);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await switchToSynced(ctx.db);
    await shareAllMissions(ctx.db);
    await emptyUploadQueue(ctx.db);
    await restoreOriginals(ctx.db, ['u1']);
    const copy = (await ctx.db.getOptional<{ id: string }>('SELECT id FROM sync_restored_rows'))!.id;
    await recordProblems(ctx.db, [{ ...tooLong(copy), code: 'row_deleted', field: null }]);
    await openActivity({ ...ctx, synced: true });
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    expect(fixing.getByText(/someone deleted it/)).toBeTruthy();
    expect(fixing.queryByRole('button', { name: /^Dismiss/ })).toBeNull();
  });

  it('a file that does not sync yet offers no Dismiss: its problems are its pre-check, fixed by editing', async () => {
    const ctx = await file(false);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha')]);
    await recordProblems(ctx.db, [tooLong('u1')]);
    await openActivity(ctx);
    const fixing = within(await screen.findByTestId('menu-section-Needs fixing'));
    expect(fixing.queryByRole('button', { name: 'Dismiss Alpha' })).toBeNull();
  });

  it('signed in, with problems to fix before sharing: says to fix them, never to subscribe', async () => {
    syncingAccount();
    const ctx = await file(false);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha'), item('u2', 'Bravo')]);
    await recordProblems(ctx.db, [tooLong('u1')]);
    await openActivity(ctx);
    expect(await screen.findByTestId('menu-section-Needs fixing')).toBeTruthy();
    expect(screen.queryByTestId('activity-waiting-summary')).toBeNull();
    expect(screen.getByText('Fix the problems above, then Start sharing. Until then, it stays on this device.')).toBeTruthy();
    expect(screen.queryByText(/Subscribe/)).toBeNull();
  });
});

const MIN = 60_000;
const DAY = 86_400_000;

type LogEntry = { subjectId: string; name: string; at: number; action?: string; fields?: string[]; subject?: string; values?: Record<string, unknown> };

/** Entries in this device's own log (a file that has never synced), as commands write them. */
async function deviceLog(db: AppDb, entries: LogEntry[]) {
  await insertRows(
    db,
    'activity_log',
    entries.map((e, i) => ({
      id: `log-${i}-${e.subjectId}`,
      mission_id: M1,
      subject: e.subject ?? 'map_item',
      subject_id: e.subjectId,
      action: e.action ?? 'updated',
      changed_fields: JSON.stringify(e.fields ?? ['geometry']),
      new_values: JSON.stringify(e.values ?? {}),
      subject_name: e.name,
      item_kind: 'point',
      sidc: null,
      occurred_at: e.at,
    })),
  );
}

/** A file with mission One, created `createdAgo` ms ago. */
async function recentFile(synced: boolean, createdAgo = DAY) {
  const ctx = makeTestContext({ synced });
  const created = Date.now() - createdAgo;
  await insertRows(ctx.db, 'missions', [{ id: M1, name: 'One', created_at: created, updated_at: created }]);
  if (synced) await emptyUploadQueue(ctx.db);
  return ctx;
}

type User = components['schemas']['User'];
const subscribed = (id: string): User => ({
  id,
  email: `${id}@test`,
  email_confirmed: true,
  needs_terms: false,
  public_id: `PUB-${id}`,
  date_joined: '2026-01-01T00:00:00Z',
  subscription: { plan: 'battalion', source: 'dev', expires_at: new Date(Date.now() + DAY).toISOString(), seats: 300 } as User['subscription'],
  subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
});

/** The open account is signed in and subscribed, so its file syncs. */
function syncingAccount() {
  useAccount.setState({ user: subscribed('a') });
  usePhoneAccounts.setState({ accounts: [{ userId: 'a', publicId: 'PUB-a', callsign: '', email: 'a@test', file: 'a.db' }], openUserId: 'a' });
}

const NOT_SYNCING_FALLBACK = "Your team's changes stop when syncing stopped. Sign back in to catch up.";

describe('Recent changes', () => {
  afterEach(() => jest.restoreAllMocks());

  it('while uploading, shows no line and pulses the waiting marks', async () => {
    syncingAccount();
    useSyncConnection.setState({ connected: true });
    const ctx = await recentFile(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha', { created_at: Date.now() - MIN, updated_at: Date.now() - MIN })]);
    await openActivity(ctx);
    expect(await screen.findByLabelText('You added Alpha')).toBeTruthy();
    // Uploading right now: no line under the header, the mark pulses instead.
    expect(screen.queryByTestId('activity-waiting-summary')).toBeNull();
    expect(screen.getByTestId('sync-mark-pulse')).toBeTruthy();
    expect(within(screen.getByTestId('history-row-waiting')).getByText('Waiting to upload')).toBeTruthy();
    expect(screen.getByTestId('menu-header-status').props.accessibilityLabel).toBe('Waiting to upload');
    expect(screen.queryByTestId('menu-section-Waiting to upload')).toBeNull();
  });

  it('rows read "You moved Alpha Platoon" with "2 min ago · 4 edits", under Today', async () => {
    const ctx = await recentFile(false);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha Platoon')]);
    const now = Date.now();
    await deviceLog(ctx.db, [0, 1, 2, 3].map((i) => ({ subjectId: 'u1', name: 'Alpha Platoon', at: now - 150_000 - i * 10_000 })));
    await openActivity(ctx);
    expect(await screen.findByLabelText('You moved Alpha Platoon')).toBeTruthy();
    expect(screen.getByText('2 min ago · 4 edits')).toBeTruthy();
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.queryByTestId('history-row-waiting')).toBeNull();
  });

  it("a rename strikes out the old name and tags the overlay's new one", async () => {
    const ctx = await recentFile(false);
    await deviceLog(ctx.db, [{ subject: 'overlay', subjectId: 'o1', name: 'Friendlyy', fields: ['name'], values: { name: 'Friendlyy overlay' }, at: Date.now() - MIN }]);
    await openActivity(ctx);
    await screen.findByLabelText('You renamed the overlay Friendlyy to Friendlyy overlay');
    expect(screen.getByText('Friendlyy').props.className).toContain('line-through');
    expect(within(screen.getByTestId('history-overlay-tag')).getByText('Friendlyy overlay')).toBeTruthy();
  });

  it("a day's last row has no rule under it", async () => {
    const ctx = await recentFile(false, 3 * DAY);
    const now = Date.now();
    await deviceLog(ctx.db, [
      { subjectId: 'a', name: 'Alpha', at: now - MIN },
      { subjectId: 'b', name: 'Bravo', at: now - 2 * MIN },
      { subjectId: 'c', name: 'Charlie', at: now - 2 * DAY },
    ]);
    await openActivity(ctx);
    await screen.findByLabelText('You moved Charlie');
    const ruled = screen.getAllByTestId('history-row').map((r) => r.props.className.includes('border-b'));
    expect(ruled).toEqual([true, false, false]);
  });

  it('a long row wraps onto more lines instead of being cut off', async () => {
    const ctx = await recentFile(false);
    const long = 'Alpha Platoon Forward Observation Team North';
    await insertRows(ctx.db, 'map_items', [item('u1', long)]);
    await deviceLog(ctx.db, [{ subjectId: 'u1', name: long, at: Date.now() - 150_000 }]);
    await openActivity(ctx);
    await screen.findByLabelText(`You moved ${long}`);
    // Word by word in a wrapping row, none cut short.
    expect(screen.getByText('Observation').props.numberOfLines).toBeUndefined();
  });

  it('says changes wait for signing back in when syncing stopped', async () => {
    const ctx = await recentFile(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha', { created_at: Date.now() - MIN, updated_at: Date.now() - MIN })]);
    await openActivity(ctx);
    expect(await screen.findByText('1 change will upload when you sign back in.')).toBeTruthy();
    expect(screen.queryByTestId('sync-mark-pulse')).toBeNull();
  });

  it('a waiting row is marked Waiting to upload', async () => {
    const ctx = await recentFile(true);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha', { created_at: Date.now() - MIN, updated_at: Date.now() - MIN })]);
    await openActivity(ctx);
    expect(await screen.findByLabelText('You added Alpha')).toBeTruthy();
    expect(within(screen.getByTestId('history-row-waiting')).getByText('Waiting to upload')).toBeTruthy();
  });

  it('tapping a row opens the item over Activity', async () => {
    const ctx = await recentFile(false);
    await insertRows(ctx.db, 'map_items', [item('u1', 'Alpha Platoon')]);
    await deviceLog(ctx.db, [{ subjectId: 'u1', name: 'Alpha Platoon', at: Date.now() - MIN }]);
    await openActivity(ctx);
    await fireEvent.press(await screen.findByRole('button', { name: 'You moved Alpha Platoon' }));
    expect(useMenu.getState().stack.map((e) => e.id)).toEqual(['activity', 'unit.edit']);
  });

  it("a deleted item's row is not tappable", async () => {
    const ctx = await recentFile(false);
    await deviceLog(ctx.db, [{ subjectId: 'gone', name: 'Bravo', action: 'deleted', fields: [], at: Date.now() - MIN }]);
    await openActivity(ctx);
    expect(await screen.findByLabelText('You deleted Bravo')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'You deleted Bravo' })).toBeNull();
  });

  it('loads 50 more near the end of the list', async () => {
    const spy = jest.spyOn(historyRepository, 'observeHistory');
    const ctx = await recentFile(false);
    const now = Date.now();
    await deviceLog(ctx.db, Array.from({ length: 60 }, (_, i) => ({ subjectId: `i${i}`, name: `Item ${i}`, at: now - MIN - i * 1000 })));
    await openActivity(ctx);
    expect(await screen.findByLabelText('You moved Item 0')).toBeTruthy();
    expect(spy).toHaveBeenLastCalledWith(ctx.db, M1, expect.objectContaining({ limit: 50 }));
    await fireEvent.scroll(screen.getByTestId('menu-panel-scroll'), {
      nativeEvent: { contentOffset: { x: 0, y: 60 * 100 }, contentSize: { width: 400, height: 61 * 100 }, layoutMeasurement: { width: 400, height: 900 } },
    });
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(ctx.db, M1, expect.objectContaining({ limit: 100 })));
  });

  it('the loading-more spinner is in the muted text colour, like the other spinners', async () => {
    const ctx = await recentFile(false);
    const now = Date.now();
    await deviceLog(ctx.db, Array.from({ length: 60 }, (_, i) => ({ subjectId: `i${i}`, name: `Item ${i}`, at: now - MIN - i * 1000 })));
    await openActivity(ctx);
    const spinner = await screen.findByTestId('history-loading-more');
    expect(spinner.props.color).toBe(themeColors('dark')['text-muted']);
  });

  it('a new change at the top does not hold the rows in view (which would push the header up)', async () => {
    await openActivity(await recentFile(true));
    await screen.findByText('No changes yet');
    // FlashList hands its scroll view the setting only while it is on.
    expect(screen.getByTestId('menu-panel-scroll').props.maintainVisibleContentPosition).toBeUndefined();
  });

  it('says No changes yet when the mission has no history', async () => {
    syncingAccount();
    await openActivity(await recentFile(true));
    expect(await screen.findByText('No changes yet')).toBeTruthy();
    expect(screen.getByLabelText('Everything is synced')).toBeTruthy();
    expect(screen.queryByText("Changes older than 30 days aren't kept.")).toBeNull();
  });

  it("ends with Changes older than 30 days aren't kept. only for a mission created more than 30 days ago", async () => {
    const old = await recentFile(false, 31 * DAY);
    await deviceLog(old.db, [{ subjectId: 'u1', name: 'Alpha', at: Date.now() - MIN }]);
    await openActivity(old);
    expect(await screen.findByText("Changes older than 30 days aren't kept.")).toBeTruthy();
    screen.unmount();

    const recent = await recentFile(false, 2 * DAY);
    await deviceLog(recent.db, [{ subjectId: 'u1', name: 'Alpha', at: Date.now() - MIN }]);
    await openActivity(recent);
    expect(await screen.findByLabelText('You moved Alpha')).toBeTruthy();
    expect(screen.queryByText("Changes older than 30 days aren't kept.")).toBeNull();
  });

  it('on a mission older than 30 days with no recent changes, says none in the last 30 days, not none yet', async () => {
    await openActivity(await recentFile(false, 31 * DAY));
    expect(await screen.findByText('No changes in the last 30 days')).toBeTruthy();
    expect(screen.getByText("Older changes aren't kept.")).toBeTruthy();
    expect(screen.queryByText('No changes yet')).toBeNull();
    // Said once: not again at the list's end.
    expect(screen.queryByText("Changes older than 30 days aren't kept.")).toBeNull();
  });

  it("says when the team's changes stopped, on a synced file whose account isn't syncing", async () => {
    const ctx = await recentFile(true);
    const at = new Date(2026, 11, 7, 14, 5).getTime();
    await ctx.db.execute('INSERT INTO ps_sync_state (priority, last_synced_at) VALUES (2147483647, ?)', [at * 1000]);
    await openActivity(ctx);
    expect(
      await screen.findByText("Your team's changes stop at 7 Dec, 14:05, when syncing stopped. Sign back in to catch up."),
    ).toBeTruthy();
  });

  it('without a last sync time, says only that syncing stopped', async () => {
    await openActivity(await recentFile(true));
    expect(await screen.findByText(NOT_SYNCING_FALLBACK)).toBeTruthy();
    expect(screen.getByLabelText('Syncing stopped')).toBeTruthy();
  });

  it('says nothing of syncing while the account syncs, or on a file that never synced', async () => {
    useAccount.setState({ user: subscribed('a') });
    usePhoneAccounts.setState({ accounts: [{ userId: 'a', publicId: 'PUB-a', callsign: '', email: 'a@test', file: 'a.db' }], openUserId: 'a' });
    await openActivity(await recentFile(true));
    expect(await screen.findByText('No changes yet')).toBeTruthy();
    expect(screen.queryByText(/syncing stopped/)).toBeNull();
    screen.unmount();

    useAccount.setState(DEFAULT_ACCOUNT);
    await openActivity(await recentFile(false));
    expect(await screen.findByText('No changes yet')).toBeTruthy();
    expect(screen.queryByText(/syncing stopped/)).toBeNull();
  });

  it("marks someone else's changes past what was seen as new, never your own", async () => {
    syncingAccount();
    const ctx = await recentFile(true);
    const at = Date.now() - MIN;
    const event = (id: number, actor: string, name: string) =>
      ctx.db.execute('INSERT INTO ps_data__synced_mission_events (id, data) VALUES (?, ?)', [
        String(id),
        JSON.stringify({ mission_id: M1, actor_public_id: actor, actor_callsign: 'GHOST', occurred_at: at - id, subject: 'map_item', subject_id: name, action: 'created', changed_fields: '[]', new_values: '{}', subject_name: name, item_kind: 'point', sidc: null }),
      ]);
    await event(5, 'OTHER0001', 'Alpha');
    await event(6, 'OTHER0001', 'Bravo');
    await event(7, 'PUB-a', 'Charlie');
    await insertRows(ctx.db, 'mission_view_state', [{ id: 'v1', mission_id: M1, last_opened_at: 1, activity_seen_event: 5, updated_at: 1 }]);
    await openActivity(ctx);

    await screen.findByLabelText('You added Charlie');
    // Which rows have the dot: each row (testID history-row) holds its label and, when new, the dot.
    const dotted = () =>
      screen
        .getAllByTestId('history-row')
        .filter((r) => within(r).queryByTestId('history-row-new'))
        .map((r) => within(r).getByLabelText(/added/).props.accessibilityLabel);
    await waitFor(() => expect(dotted()).toEqual(['GHOST added Bravo']));
    expect(screen.getByLabelText('GHOST added Bravo').props.accessibilityHint).toMatch(/^New\. /);
  });

  it("calls the open account's own synced changes You", async () => {
    usePhoneAccounts.setState({ accounts: [{ userId: 'a', publicId: 'PUB-a', callsign: '', email: 'a@test', file: 'a.db' }], openUserId: 'a' });
    const spy = jest.spyOn(historyRepository, 'observeHistory');
    await openActivity(await recentFile(true));
    await screen.findByText('No changes yet');
    expect(spy).toHaveBeenLastCalledWith(expect.anything(), M1, expect.objectContaining({ selfPublicId: 'PUB-a' }));
  });

  it("your own rows' initials come from your callsign in this mission, not the device's", async () => {
    syncingAccount();
    useProfile.setState({ callsign: 'HAWK' });
    usePhoneAccounts.setState({ accounts: [{ userId: 'a', publicId: 'PUB-a', callsign: 'HAWK', email: 'a@test', file: 'a.db' }], openUserId: 'a' });
    const ctx = await recentFile(true);
    await ctx.db.execute('INSERT INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [
      'r-me',
      JSON.stringify({ mission_id: M1, public_id: 'PUB-a', callsign: 'GHOST', is_owner: 0, state: 'active', joined_at: '2026-11-22T00:00:00Z', departure_reason: '' }),
    ]);
    await ctx.db.execute('INSERT INTO ps_data__synced_mission_events (id, data) VALUES (?, ?)', [
      '5',
      JSON.stringify({ mission_id: M1, actor_public_id: 'PUB-a', actor_callsign: 'GHOST', occurred_at: Date.now() - MIN, subject: 'map_item', subject_id: 'Alpha', action: 'created', changed_fields: '[]', new_values: '{}', subject_name: 'Alpha', item_kind: 'point', sidc: null }),
    ]);
    await openActivity(ctx);
    await screen.findByLabelText('You added Alpha');
    await waitFor(() => expect(screen.getByText('GH')).toBeTruthy());
    expect(screen.queryByText('HA')).toBeNull();
  });

  it('prunes the device log when the panel opens', async () => {
    const ctx = await recentFile(false, 40 * DAY);
    await deviceLog(ctx.db, [{ subjectId: 'u1', name: 'Alpha', at: Date.now() - 35 * DAY }]);
    await openActivity(ctx);
    await waitFor(async () => expect(await ctx.db.getAll('SELECT id FROM activity_log')).toEqual([]));
  });
});

describe('waitingLine', () => {
  it('counts the changes and says why they wait', () => {
    expect(waitingLine(4, 'uploading')).toBeNull();
    expect(waitingLine(1, 'offline')).toEqual({ lead: 'Not connected.', text: "1 change will upload when you're back online." });
    expect(waitingLine(2, 'stopped')).toEqual({ lead: null, text: '2 changes will upload when you sign back in.' });
    expect(waitingLine(0, 'offline')).toBeNull();
  });
});
