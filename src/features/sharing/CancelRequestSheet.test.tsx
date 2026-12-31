import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { DEFAULT_ACCOUNT, useAccount, type AccountState } from '@/stores/account';
import { useInvitesStore } from '@/stores/invites';
import { renderWithProviders } from '@/test-utils/render';

import * as api from './api';
import { CancelRequestSheet } from './CancelRequestSheet';

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('./api', () => ({ ...jest.requireActual('./api'), myInvites: jest.fn(), myRequests: jest.fn(), cancelRequest: jest.fn() }));
const mocked = api as jest.Mocked<typeof api>;

const USER = { id: 'u1', public_id: 'VPR123', subscription: null } as unknown as NonNullable<AccountState['user']>;
const ok = <T,>(value: T) => ({ ok: true as const, value });

beforeEach(() => {
  jest.clearAllMocks();
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER });
  mocked.myInvites.mockResolvedValue(ok([]) as never);
  mocked.myRequests.mockResolvedValue(ok([]) as never);
});

describe('CancelRequestSheet', () => {
  it('asks in a sheet like the other confirms: the words, Keep waiting beside a red Cancel request, no ✕', async () => {
    await renderWithProviders(<CancelRequestSheet requestId="r1" name="Op Cobra" />);
    expect(screen.getByRole('header', { name: 'Cancel request?' })).toBeTruthy();
    expect(screen.getByText("You'll stop waiting to join Op Cobra. To ask again, scan its code.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Keep waiting' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel request' }).props.className).toContain('bg-danger-strong');
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('Cancel request cancels it, fetches the lists again and closes', async () => {
    mocked.cancelRequest.mockResolvedValue(ok(undefined) as never);
    const refresh = jest.spyOn(useInvitesStore.getState(), 'refresh');
    await renderWithProviders(<CancelRequestSheet requestId="r1" name="Op Cobra" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel request' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect(mocked.cancelRequest).toHaveBeenCalledWith('r1');
    expect(refresh).toHaveBeenCalled();
  });

  it('Keep waiting sends nothing', async () => {
    await renderWithProviders(<CancelRequestSheet requestId="r1" name="Op Cobra" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Keep waiting' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mocked.cancelRequest).not.toHaveBeenCalled();
  });

  it('a refusal says what happened under the words, and the sheet stays', async () => {
    mocked.cancelRequest.mockResolvedValue({ ok: false, error: { code: 'offline', message: '' } } as never);
    await renderWithProviders(<CancelRequestSheet requestId="r1" name="Op Cobra" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel request' }));
    expect(await screen.findByText(/^Couldn't reach RTAP/)).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});
