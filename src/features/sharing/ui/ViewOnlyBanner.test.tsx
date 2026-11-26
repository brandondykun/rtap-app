import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createMission } from '@/features/missions/commands';
import type { components } from '@/lib/api/schema';
import { makeTestContext } from '@/lib/db/test-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { renderWithProviders } from '@/test-utils/render';

import { VIEW_ONLY_TEXT, ViewOnlyBanner } from './ViewOnlyBanner';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

type User = components['schemas']['User'];
const ME = 'MEME-2345';

beforeEach(() => {
  jest.clearAllMocks();
  useAccount.setState(DEFAULT_ACCOUNT);
});

describe('ViewOnlyBanner', () => {
  it('says the mission is view-only; Make a copy makes "<name> (copy)" and opens it', async () => {
    const ctx = makeTestContext({ synced: true });
    const r = await createMission(ctx, { name: 'Op Northfield' });
    if (!r.ok) throw new Error('setup');
    useAccount.setState({ user: { id: 'u-me', email: 'me@test', email_confirmed: true, public_id: ME, date_joined: '2026-01-01T00:00:00Z', subscription: null } as User });
    await renderWithProviders(<ViewOnlyBanner missionId={r.value.id} />, ctx);

    expect(VIEW_ONLY_TEXT).toBe('Your subscription has ended. This shared mission is view-only.');
    expect(screen.getByText(VIEW_ONLY_TEXT)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Make a copy' }));

    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledTimes(1));
    const copyId = (mockRouter.replace.mock.calls[0][0] as { params: { missionId: string } }).params.missionId;
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/missions/[missionId]', params: { missionId: copyId } });
    expect(copyId).not.toBe(r.value.id);
    expect(await ctx.db.getOptional('SELECT name, created_by FROM missions WHERE id = ?', [copyId])).toEqual({ name: 'Op Northfield (copy)', created_by: ME });
  });
});
