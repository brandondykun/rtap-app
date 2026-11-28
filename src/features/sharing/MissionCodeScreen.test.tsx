import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts } from '@/stores/phone-accounts';
import { renderWithProviders } from '@/test-utils/render';

import * as api from './api';
import { MissionCodeScreen } from './MissionCodeScreen';
import { M, sharedMission } from './team-fixtures';

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('./api', () => ({
  ...jest.requireActual('./api'),
  getJoinCode: jest.fn(async () => ({ ok: true, value: 'join-code-0123456789ab' })),
  resetJoinCode: jest.fn(async () => ({ ok: true, value: 'join-code-new-456789ab' })),
}));

beforeEach(() => {
  jest.clearAllMocks();
  useAccount.setState(DEFAULT_ACCOUNT);
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
});

describe('MissionCodeScreen', () => {
  it("shows the mission's code under its title, with the mission's name and what to do with it", async () => {
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('member'));
    expect(screen.getByRole('header', { name: 'Mission code' })).toBeTruthy();
    expect(await screen.findByTestId('mission-code-qr')).toBeTruthy();
    expect(await screen.findByText('Op Northfield')).toBeTruthy();
    expect(screen.getByText('Scan in RTAP to request to join')).toBeTruthy();
    expect(screen.getByText("Turn your screen brightness up if it won't scan.")).toBeTruthy();
    expect(api.getJoinCode).toHaveBeenCalledWith(M);
  });

  it('has a ✕ that closes it (iPhone landscape shows it full screen, with no swipe to close)', async () => {
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('member'));
    await screen.findByTestId('mission-code-qr');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('only the owner can reset it', async () => {
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('member'));
    await screen.findByTestId('mission-code-qr');
    expect(screen.queryByLabelText('Reset code')).toBeNull();
  });

  it('Reset code asks first, with the exact copy, then resets', async () => {
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('owner'));
    await screen.findByTestId('mission-code-qr');
    await fireEvent.press(await screen.findByLabelText('Reset code'));
    expect(screen.getByText('Reset the code? The old code stops working.')).toBeTruthy();
    expect(api.resetJoinCode).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Reset'));
    await waitFor(() => expect(api.resetJoinCode).toHaveBeenCalledWith(M));
    await waitFor(() => expect(screen.queryByText('Reset the code? The old code stops working.')).toBeNull());
  });

  it("a code that won't load says why, with Try again instead of a spinner forever; Try again loads it", async () => {
    jest.mocked(api.getJoinCode).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: 'No connection. Try again.' } });
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('member'));
    expect(await screen.findByText("Couldn't load the mission code. You're offline. Connect to the internet, then tap Try again.")).toBeTruthy();
    expect(screen.queryByTestId('mission-code-loading')).toBeNull();
    expect(screen.getByTestId('mission-code-failed')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('mission-code-qr')).toBeTruthy();
    expect(screen.queryByText(/Couldn't load/)).toBeNull();
  });
  // Android never paints a view added inside one that clips to rounded corners after that one is on screen: the code
  // arrives after the sheet opens, so a clipping tile showed it as a blank white square.
  it('neither the tile nor the code clips to its corners, so the code arriving late still shows on Android', async () => {
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('member'));
    const qr = await screen.findByTestId('mission-code-qr');
    expect(screen.getByTestId('mission-code-tile').props.className).not.toContain('overflow-hidden');
    expect(qr.props.className).not.toContain('overflow-hidden');
  });
});
