import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import type { components } from '@/lib/api/schema';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import { createMission, deleteMission } from './commands';
import { ONLY_OWNER_RENAMES, RenameMissionScreen } from './RenameMissionScreen';
import { findMission } from './repository';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

beforeEach(() => {
  jest.clearAllMocks();
  useAccount.setState(DEFAULT_ACCOUNT);
  useToast.setState({ toast: null });
});

async function open() {
  const ctx = makeTestContext();
  const r = await createMission(ctx, { name: 'Op Iron' });
  if (!r.ok) throw new Error('setup');
  await renderWithProviders(<RenameMissionScreen missionId={r.value.id} />, ctx);
  await screen.findByDisplayValue('Op Iron');
  return { ctx, id: r.value.id };
}

describe('RenameMissionScreen', () => {
  it('opens with the current name and saves a new one', async () => {
    const { ctx, id } = await open();
    expect(screen.getByText('Rename mission')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Mission name'), 'Op Steel');
    await fireEvent.press(screen.getByText('Save'));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect((await findMission(ctx.db, id))?.name).toBe('Op Steel');
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Success);
  });

  it('shows an error for a blank name and stays open', async () => {
    const { ctx, id } = await open();
    await fireEvent.changeText(screen.getByLabelText('Mission name'), '  ');
    await fireEvent.press(screen.getByText('Save'));
    expect(await screen.findByText('Enter a mission name.')).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect((await findMission(ctx.db, id))?.name).toBe('Op Iron');
  });

  it('cancels without saving', async () => {
    const { ctx, id } = await open();
    await fireEvent.changeText(screen.getByLabelText('Mission name'), 'Op Steel');
    await fireEvent.press(screen.getByText('Cancel'));
    expect(mockRouter.back).toHaveBeenCalled();
    expect((await findMission(ctx.db, id))?.name).toBe('Op Iron');
  });

  it('closes when the mission was deleted before Save', async () => {
    const { ctx, id } = await open();
    await deleteMission(ctx, id);
    await fireEvent.press(screen.getByText('Save'));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
  });

  it('closes for an unknown mission', async () => {
    await renderWithProviders(<RenameMissionScreen missionId="nope" />);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(screen.queryByLabelText('Mission name')).toBeNull();
  });

  it("refuses a shared mission the user doesn't own: nothing editable, back with a message", async () => {
    const ctx = makeTestContext({ synced: true });
    const r = await createMission(ctx, { name: 'Op Shared' });
    if (!r.ok) throw new Error('setup');
    for (const [publicId, isOwner] of [['RAVN-2345', true], ['MEME-2345', false]] as const) {
      const data = { mission_id: r.value.id, public_id: publicId, callsign: publicId, is_owner: isOwner ? 1 : 0, state: 'active', departure_reason: '', joined_at: '2026-11-20T00:00:00Z' };
      await ctx.db.execute('INSERT INTO ps_data__synced_mission_members (id, data) VALUES (?, ?)', [`r-${publicId}`, JSON.stringify(data)]);
    }
    useAccount.setState({
      user: { id: 'u-me', email: 'me@test', email_confirmed: true, public_id: 'MEME-2345', date_joined: '2026-01-01T00:00:00Z', subscription: null } as components['schemas']['User'],
    });
    await renderWithProviders(<RenameMissionScreen missionId={r.value.id} />, ctx);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect(screen.queryByLabelText('Mission name')).toBeNull();
    expect(useToast.getState().toast?.message).toBe(ONLY_OWNER_RENAMES);
    expect((await findMission(ctx.db, r.value.id))?.name).toBe('Op Shared');
  });
});
