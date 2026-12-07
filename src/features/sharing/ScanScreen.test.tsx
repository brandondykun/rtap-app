import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import * as api from './api';
import { CALLSIGN_REQUIRED } from './api';
import { NOT_AN_RTAP_CODE, WRONG_KIND_MISSION, WRONG_KIND_PERSON } from './codes';
import { takeInvitesChanged } from './invites-changed';
import { dimPath, HOLE_RADIUS, RESCAN_AFTER_MS, ScanScreen, scanFrame } from './ScanScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

type Scanned = { data: string; type: string };
let mockOnScanned: ((r: Scanned) => void) | undefined;
let mockPermission: { granted: boolean; canAskAgain: boolean; status: string } | null;
const mockRequestPermission = jest.fn(async () => mockPermission);
jest.mock('expo-camera', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    CameraView: (props: { onBarcodeScanned?: (r: Scanned) => void }) => {
      mockOnScanned = props.onBarcodeScanned;
      return <View testID="camera" />;
    },
    useCameraPermissions: () => [mockPermission, mockRequestPermission],
  };
});
jest.mock('./api', () => {
  const actual = jest.requireActual('./api');
  return {
    ...actual,
    inviteUser: jest.fn(async () => ({ ok: true, value: { invited_user: { public_id: 'HAWK-2345', preferred_callsign: 'HAWK' } } })),
    requestToJoin: jest.fn(async () => ({ ok: true, value: { mission_name: 'Op Northfield' } })),
  };
});

const M = '01111111-1111-4111-8111-111111111111';
const PERSON = 'rtap:u1:HAWK-2345';
const MISSION = 'rtap:j1:K7MQ4XRT';

const scan = (data: string) => act(async () => mockOnScanned?.({ data, type: 'qr' }));

beforeEach(() => {
  jest.clearAllMocks();
  mockOnScanned = undefined;
  mockPermission = { granted: true, canAskAgain: true, status: 'granted' };
  useToast.setState({ toast: null });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('ScanScreen', () => {
  it('from Invite, given a mission code: shows the wrong-kind message and sends nothing', async () => {
    await renderWithProviders(<ScanScreen want="person" missionId={M} />);
    await scan(MISSION);
    expect(await screen.findByText(WRONG_KIND_MISSION)).toBeTruthy();
    expect(api.inviteUser).not.toHaveBeenCalled();
    expect(api.requestToJoin).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('from Scan to join, given a person code: shows the wrong-kind message and sends nothing', async () => {
    await renderWithProviders(<ScanScreen want="mission" />);
    await scan(PERSON);
    expect(await screen.findByText(WRONG_KIND_PERSON)).toBeTruthy();
    expect(api.requestToJoin).not.toHaveBeenCalled();
  });

  it('anything else is not an RTAP code', async () => {
    await renderWithProviders(<ScanScreen want="mission" />);
    await scan('https://example.com');
    expect(await screen.findByText(NOT_AN_RTAP_CODE)).toBeTruthy();
    expect(api.requestToJoin).not.toHaveBeenCalled();
  });

  it('a person code from Invite invites them, toasts and goes back', async () => {
    await renderWithProviders(<ScanScreen want="person" missionId={M} />);
    await scan(PERSON);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(api.inviteUser).toHaveBeenCalledTimes(1);
    expect(api.inviteUser).toHaveBeenCalledWith(M, 'HAWK-2345');
    expect(useToast.getState().toast).toMatchObject({ message: 'Invite sent to HAWK', kind: 'info' });
    expect(takeInvitesChanged(M)).toBe(true);
  });

  it('while the invite is sent, says so with a spinner', async () => {
    jest.mocked(api.inviteUser).mockImplementationOnce(() => new Promise(() => {}));
    await renderWithProviders(<ScanScreen want="person" missionId={M} />);
    await scan(PERSON);
    expect(screen.getByTestId('scan-sending')).toBeTruthy();
    expect(screen.getByText('Sending the invite…')).toBeTruthy();
    expect(screen.queryByText('Looking for a code')).toBeNull();
  });

  it('while the request to join is sent, says so with a spinner', async () => {
    jest.mocked(api.requestToJoin).mockImplementationOnce(() => new Promise(() => {}));
    await renderWithProviders(<ScanScreen want="mission" />);
    await scan(MISSION);
    expect(screen.getByText('Sending your request to join…')).toBeTruthy();
  });

  it('reads a code once, though the camera reports it on every frame', async () => {
    jest.mocked(api.inviteUser).mockImplementationOnce(() => new Promise(() => {}));
    await renderWithProviders(<ScanScreen want="person" missionId={M} />);
    await scan(PERSON);
    await scan(PERSON);
    expect(api.inviteUser).toHaveBeenCalledTimes(1);
  });

  it('a code whose send failed can be scanned again, once the message has had a moment', async () => {
    jest.useFakeTimers();
    jest.mocked(api.requestToJoin).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: 'No connection. Try again.' } });
    await renderWithProviders(<ScanScreen want="mission" />);
    await scan(MISSION);
    expect(await screen.findByText("You're offline, so nothing was sent. Connect to the internet, then scan the code again.")).toBeTruthy();
    // The camera still sees it: not sent again at once.
    await scan(MISSION);
    expect(api.requestToJoin).toHaveBeenCalledTimes(1);

    await act(async () => jest.advanceTimersByTime(RESCAN_AFTER_MS));
    await scan(MISSION);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(api.requestToJoin).toHaveBeenCalledTimes(2);
  });

  it('a mission code from Scan to join requests to join, toasts Request sent and goes back', async () => {
    await renderWithProviders(<ScanScreen want="mission" />);
    await scan(MISSION);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(api.requestToJoin).toHaveBeenCalledWith('K7MQ4XRT');
    expect(useToast.getState().toast).toMatchObject({ message: 'Request sent to Op Northfield', kind: 'info' });
  });

  it('callsign_required shows the callsign message and stays open', async () => {
    jest.mocked(api.requestToJoin).mockResolvedValueOnce({ ok: false, error: { code: 'callsign_required', message: 'server text' } });
    await renderWithProviders(<ScanScreen want="mission" />);
    await scan(MISSION);
    expect(await screen.findByText(CALLSIGN_REQUIRED)).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('asks for the camera on first use', async () => {
    mockPermission = { granted: false, canAskAgain: true, status: 'undetermined' };
    await renderWithProviders(<ScanScreen want="mission" />);
    await waitFor(() => expect(mockRequestPermission).toHaveBeenCalled());
    expect(screen.queryByTestId('camera')).toBeNull();
  });

  it('camera access denied: says how to turn it on', async () => {
    mockPermission = { granted: false, canAskAgain: false, status: 'denied' };
    await renderWithProviders(<ScanScreen want="mission" />);
    expect(screen.getByText("Camera access is off, so codes can't be scanned. Tap Open Settings, turn on Camera, then come back.")).toBeTruthy();
    expect(screen.getByLabelText('Open Settings')).toBeTruthy();
    expect(mockRequestPermission).not.toHaveBeenCalled();
  });

  it('denied once but can ask again (Android): says so and offers Allow camera, which asks again', async () => {
    mockPermission = { granted: false, canAskAgain: true, status: 'denied' };
    await renderWithProviders(<ScanScreen want="mission" />);
    expect(screen.getByText("Camera access is off, so codes can't be scanned. Tap Allow camera to turn it on.")).toBeTruthy();
    expect(screen.queryByLabelText('Open Settings')).toBeNull();
    expect(mockRequestPermission).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Allow camera'));
    expect(mockRequestPermission).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['mission', 'Join a mission', "Point at a mission's QR code", 'It scans on its own. The mission owner gets your request to join.'],
    ['person', 'Invite a teammate', "Point at a teammate's QR code", 'It scans on its own. They find their code on their Account screen, and get an invite to this mission.'],
  ] as const)('from %s: the title, what to point at, and Looking for a code', async (want, title, heading, body) => {
    await renderWithProviders(<ScanScreen want={want} missionId={M} />);
    expect(screen.getByRole('header', { name: title })).toBeTruthy();
    expect(screen.getByText(heading)).toBeTruthy();
    expect(screen.getByText(body)).toBeTruthy();
    expect(screen.getByTestId('scan-status')).toHaveTextContent('Looking for a code');
    expect(screen.getByTestId('scan-line')).toBeTruthy();
  });

  it('camera denied: no status and no scan line', async () => {
    mockPermission = { granted: false, canAskAgain: false, status: 'denied' };
    await renderWithProviders(<ScanScreen want="mission" />);
    expect(screen.queryByTestId('scan-status')).toBeNull();
    expect(screen.queryByTestId('scan-line')).toBeNull();
  });

  it('places the window under the title in portrait, and left of the words in landscape', () => {
    const insets = { top: 47, bottom: 34, left: 0, right: 0 };
    expect(scanFrame(390, 844, insets, false)).toEqual({ size: 278, left: 56, top: 232 });
    expect(scanFrame(844, 390, { top: 0, bottom: 21, left: 47, right: 47 }, true)).toEqual({ size: 250, left: 196, top: 70 });
    // A short phone: the window stays clear of the close button and title.
    expect(scanFrame(320, 480, insets, false).top).toBe(143);
  });

  it('cuts a rounded window out of the dim layer, its corners inside the brackets', () => {
    expect(HOLE_RADIUS).toBe(18);
    expect(dimPath(390, 844, { left: 56, top: 232, size: 278 })).toBe(
      'M0 0H390V844H0ZM74 232H316A18 18 0 0 1 334 250V492A18 18 0 0 1 316 510H74A18 18 0 0 1 56 492V250A18 18 0 0 1 74 232Z',
    );
  });

  it('Back (top left, as on every page) goes back', async () => {
    await renderWithProviders(<ScanScreen want="mission" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('on iOS, opened from Team (over its modal card), it closes with ✕ instead of Back', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'ios');
    try {
      await renderWithProviders(<ScanScreen want="person" missionId="m1" />);
      expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
      expect(mockRouter.back).toHaveBeenCalled();
    } finally {
      platform.restore();
    }
  });

  it('on Android, opened from Team, it keeps Back (it slides in as a page there)', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    try {
      await renderWithProviders(<ScanScreen want="person" missionId="m1" />);
      expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    } finally {
      platform.restore();
    }
  });

  it('on iOS, opened from Missions (a page, not a modal), it keeps Back', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'ios');
    try {
      await renderWithProviders(<ScanScreen want="mission" />);
      expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    } finally {
      platform.restore();
    }
  });

  it('joining, Enter code opens the sheet to type a mission code instead; inviting has none', async () => {
    const view = await renderWithProviders(<ScanScreen want="mission" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Enter code' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/missions/join-code');
    view.unmount();
    await renderWithProviders(<ScanScreen want="person" missionId={M} />);
    expect(screen.queryByRole('button', { name: 'Enter code' })).toBeNull();
  });
});
