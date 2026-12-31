import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { AccessibilityInfo, Share } from 'react-native';

import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts } from '@/stores/phone-accounts';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import * as api from './api';
import { MissionCodeScreen } from './MissionCodeScreen';
import { JOIN_CODE, M, serverMission, sharedMission } from './team-fixtures';

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('./api', () => ({
  ...jest.requireActual('./api'),
  resetJoinCode: jest.fn(async () => ({ ok: true, value: 'P3WD8HNA' })),
}));

// The QR drawing, as the text it encodes.
jest.mock('react-native-qrcode-svg', () => {
  const { Text } = jest.requireActual('react-native');
  return function QRCode({ value }: { value: string }) {
    return <Text testID="qr-value">{value}</Text>;
  };
});
/** What the QR on screen holds. */
const shown = () => String(screen.getByTestId('qr-value', { includeHiddenElements: true }).props.children);

beforeEach(() => {
  jest.clearAllMocks();
  useToast.setState({ toast: null });
  useAccount.setState(DEFAULT_ACCOUNT);
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
});

const RESET_HINT = 'Code shared with the wrong people? Reset it — the old one stops working.';

describe('MissionCodeScreen', () => {
  it("shows the mission's code under its title, with the mission's name and what to do with it", async () => {
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('member'));
    expect(screen.getByRole('header', { name: 'Mission code' })).toBeTruthy();
    expect(await screen.findByTestId('mission-code-qr')).toBeTruthy();
    expect(await screen.findByText('Op Northfield')).toBeTruthy();
    expect(screen.getByText('Scan it or type it in RTAP to request to join')).toBeTruthy();
    expect(screen.getByText("Turn your screen brightness up if it won't scan.")).toBeTruthy();
  });

  it('shows the code to type under the QR (K7MQ-4XRT), with Copy and Share to send it in a message', async () => {
    const copy = jest.spyOn(Clipboard, 'setStringAsync').mockResolvedValue(true);
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('member'));
    expect(await screen.findByTestId('mission-code-code')).toHaveTextContent('K7MQ-4XRT');
    await fireEvent.press(screen.getByRole('button', { name: 'Copy' }));
    expect(copy).toHaveBeenCalledWith('K7MQ-4XRT');
    // The button says Copied itself (no toast: it would only show once the sheet had closed).
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
    expect(useToast.getState().toast).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Share' }));
    expect(share).toHaveBeenCalledWith({
      message: 'Join "Op Northfield" in RTAP: on Missions, tap Join a mission, then Enter code, and type K7MQ-4XRT.',
    });
  });

  it('draws the code synced to this device, with no call to the server (so it shows offline)', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('member'));
    await screen.findByTestId('mission-code-qr');
    expect(shown()).toBe(`rtap:j1:${JOIN_CODE}`);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('a code reset anywhere arrives by sync and replaces the one shown', async () => {
    const ctx = await sharedMission('member');
    await renderWithProviders(<MissionCodeScreen missionId={M} />, ctx);
    await screen.findByTestId('mission-code-qr');
    await serverMission(ctx.db, 0, 'RAVN-2345', 'R2ZT5GVB');
    await waitFor(() => expect(shown()).toBe('rtap:j1:R2ZT5GVB'));
  });

  it("a code that hasn't reached the device yet says so and that it comes on its own, with no Try again", async () => {
    const ctx = await sharedMission('member');
    await serverMission(ctx.db, 0, 'RAVN-2345', null);
    await renderWithProviders(<MissionCodeScreen missionId={M} />, ctx);
    expect(await screen.findByText("The mission code hasn't reached this device yet. Connect to the internet; it shows here once it arrives.")).toBeTruthy();
    expect(screen.getByTestId('mission-code-failed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    await serverMission(ctx.db, 0, 'RAVN-2345', JOIN_CODE);
    expect(await screen.findByTestId('mission-code-qr')).toBeTruthy();
  });

  it('has a ✕ that closes it (iPhone landscape shows it full screen, with no swipe to close)', async () => {
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('member'));
    await screen.findByTestId('mission-code-qr');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('tells a member that scanning only asks to join, and who approves', async () => {
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('member'));
    expect(await screen.findByText('Anyone who scans or types this code asks to join. RAVEN approves requests.')).toBeTruthy();
  });

  it('tells a member who can add people that requests show on Team for them to approve', async () => {
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('member', 1));
    expect(await screen.findByText('Anyone who scans or types this code asks to join. Requests show on Team, where you can approve them.')).toBeTruthy();
  });

  it('the owner gets the reset line, not the approval line', async () => {
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('owner'));
    await screen.findByLabelText('Reset code');
    expect(screen.queryByText(/asks to join/)).toBeNull();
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
    // The sheet turns into its confirm step: no code, the words, Cancel beside a red Reset.
    expect(screen.getByRole('header', { name: 'Reset code' })).toBeTruthy();
    expect(screen.getByText('Reset the code? The old code stops working.')).toBeTruthy();
    expect(screen.queryByTestId('mission-code-qr')).toBeNull();
    expect(screen.getByRole('button', { name: 'Reset' }).props.className).toContain('bg-danger-strong');
    expect(api.resetJoinCode).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Reset'));
    await waitFor(() => expect(api.resetJoinCode).toHaveBeenCalledWith(M));
    await waitFor(() => expect(screen.queryByText('Reset the code? The old code stops working.')).toBeNull());
    // At once, before sync brings it.
    expect(shown()).toBe('rtap:j1:P3WD8HNA');
  });

  it('a reset says so on the code it comes back to: New code by the code, the line in green, and a screen reader hears it', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('owner'));
    await screen.findByTestId('mission-code-qr');
    expect(screen.queryByTestId('mission-code-new')).toBeNull();
    expect(screen.getByText(RESET_HINT)).toBeTruthy();
    await fireEvent.press(await screen.findByLabelText('Reset code'));
    await fireEvent.press(screen.getByLabelText('Reset'));
    expect(await screen.findByTestId('mission-code-new')).toHaveTextContent(/New code$/);
    expect(screen.getByText('Code reset. The old code no longer works.').props.className).toContain('text-success');
    expect(screen.queryByText(RESET_HINT)).toBeNull();
    // Reset stays there, to reset it again.
    expect(screen.getByLabelText('Reset code')).toBeTruthy();
    expect(announce).toHaveBeenCalledWith('Code reset');
  });

  it('a reset that fails says nothing of success', async () => {
    jest.mocked(api.resetJoinCode).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: '' } });
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('owner'));
    await screen.findByTestId('mission-code-qr');
    await fireEvent.press(await screen.findByLabelText('Reset code'));
    await fireEvent.press(screen.getByLabelText('Reset'));
    expect(await screen.findByText(/^Couldn't reach RTAP/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await screen.findByTestId('mission-code-qr');
    expect(screen.queryByTestId('mission-code-new')).toBeNull();
    expect(screen.getByText(RESET_HINT)).toBeTruthy();
  });

  it('Cancel on the confirm step goes back to the code, unchanged', async () => {
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('owner'));
    await screen.findByTestId('mission-code-qr');
    await fireEvent.press(await screen.findByLabelText('Reset code'));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByTestId('mission-code-qr')).toBeTruthy();
    expect(api.resetJoinCode).not.toHaveBeenCalled();
  });

  // Android never paints a view added inside one that clips to rounded corners after that one is on screen: the code
  // arrives after the sheet opens, so a clipping tile showed it as a blank white square.
  it('neither the tile nor the code clips to its corners, so a code arriving late (a reset) still shows on Android', async () => {
    await renderWithProviders(<MissionCodeScreen missionId={M} />, await sharedMission('member'));
    const qr = await screen.findByTestId('mission-code-qr');
    expect(screen.getByTestId('mission-code-tile').props.className).not.toContain('overflow-hidden');
    expect(qr.props.className).not.toContain('overflow-hidden');
  });
});
