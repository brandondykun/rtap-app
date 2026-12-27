import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { components } from '@/lib/api/schema';
import { saveTokens } from '@/lib/api/tokens';
import { CALLSIGN_RULE } from '@/lib/identity/callsign';
import { CALLSIGN_DEFAULT_LINE, CALLSIGN_REQUIRED } from '@/features/sharing/messages';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import { CallsignSheet } from './CallsignSheet';
import { saveCallsign } from './callsign-sync';

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
// The stub behaves as the profile's own save; spied on to prove the sheet goes through it.
jest.mock('./callsign-sync', () => {
  const actual = jest.requireActual('./callsign-sync');
  return { ...actual, saveCallsign: jest.fn(actual.saveCallsign) };
});
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

const USER: components['schemas']['User'] = {
  id: '6f1c1f9e-6b3c-4c8e-9f27-2d6f0c0a1b2c',
  email: 'viper1@ridgeline.team',
  email_confirmed: true,
  needs_terms: false,
  public_id: 'VPR123',
  preferred_callsign: 'VIPER 1',
  date_joined: '2026-11-19T00:00:00Z',
  subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
};

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(async () => {
  Object.assign(mockDims, { width: 390, height: 844 });
  secureStore.__store.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (r: Request) =>
    r.method === 'PATCH' ? json(200, { ...USER, ...((await r.clone().json()) as object) }) : json(200, USER),
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER });
  useProfile.setState({ ...DEFAULT_PROFILE, callsign: 'VIPER 1' });
  useToast.setState({ toast: null });
  await saveTokens({
    access: 'a',
    refresh: 'r',
    access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
  });
  mockRouter.back.mockClear();
  jest.mocked(saveCallsign).mockClear();
});

describe('CallsignSheet', () => {
  it('is titled Callsign, with the field labelled and prefilled, and the default line', async () => {
    await renderWithProviders(<CallsignSheet />);
    expect(screen.getByRole('header', { name: 'Callsign' })).toBeTruthy();
    expect(screen.getByText('CALLSIGN', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByLabelText('Callsign').props.value).toBe('VIPER 1');
    expect(screen.getByText(CALLSIGN_DEFAULT_LINE)).toBeTruthy();
    // The app's regular field: an × empties it.
    await fireEvent.press(screen.getByRole('button', { name: 'Clear Callsign' }));
    expect(screen.getByLabelText('Callsign').props.value).toBe('');
  });

  it('Save saves it through saveCallsign, normalised, and closes', async () => {
    await renderWithProviders(<CallsignSheet />);
    await fireEvent.changeText(screen.getByLabelText('Callsign'), '  viper   2 ');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(saveCallsign).toHaveBeenCalledWith('  viper   2 ');
    expect(useProfile.getState().callsign).toBe('VIPER 2');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('Done on the keyboard saves it too', async () => {
    await renderWithProviders(<CallsignSheet />);
    const field = screen.getByLabelText('Callsign');
    await fireEvent.changeText(field, 'ghost 4');
    await fireEvent(field, 'submitEditing');
    expect(useProfile.getState().callsign).toBe('GHOST 4');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('Cancel, the ✕ or closing the sheet drops the edit', async () => {
    await renderWithProviders(<CallsignSheet />);
    await fireEvent.changeText(screen.getByLabelText('Callsign'), 'ghost 5');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(2);
    await screen.unmount();
    expect(saveCallsign).not.toHaveBeenCalled();
    expect(useProfile.getState().callsign).toBe('VIPER 1');
  });

  it('an invalid one shows the rule, stays open and changes nothing', async () => {
    await renderWithProviders(<CallsignSheet />);
    await fireEvent.changeText(screen.getByLabelText('Callsign'), 'VIPER_1!');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(CALLSIGN_RULE)).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(useProfile.getState().callsign).toBe('VIPER 1');
    // Typing again clears the refusal.
    await fireEvent.changeText(screen.getByLabelText('Callsign'), 'VIPER 3');
    expect(screen.queryByText(CALLSIGN_RULE)).toBeNull();
  });

  it('one over 16 characters shows the rule and stays open', async () => {
    await renderWithProviders(<CallsignSheet />);
    await fireEvent.changeText(screen.getByLabelText('Callsign'), 'ABCDEFGHIJKLMNOPQ');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(CALLSIGN_RULE)).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(useProfile.getState().callsign).toBe('VIPER 1');
  });

  it('signed in, it cannot be emptied', async () => {
    await renderWithProviders(<CallsignSheet />);
    await fireEvent.changeText(screen.getByLabelText('Callsign'), '   ');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(CALLSIGN_REQUIRED)).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(useProfile.getState().callsign).toBe('VIPER 1');
  });

  it('signed in, it reaches the account', async () => {
    await renderWithProviders(<CallsignSheet />);
    await fireEvent.changeText(screen.getByLabelText('Callsign'), 'viper 2');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(useAccount.getState().user?.preferred_callsign).toBe('VIPER 2'));
    expect(useToast.getState().toast).toBeNull();
  });

  it('scrolls when taller than the screen (landscape)', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<CallsignSheet />);
    expect(screen.getByTestId('callsign-form-scroll')).toBeTruthy();
  });
});
