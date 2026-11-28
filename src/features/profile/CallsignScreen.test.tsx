import { fireEvent, screen } from '@testing-library/react-native';

import { CALLSIGN_DEFAULT_LINE } from '@/features/sharing/messages';
import { CALLSIGN_REQUIRED } from '@/features/sharing/api';
import type { components } from '@/lib/api/schema';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { renderWithProviders } from '@/test-utils/render';

import { CallsignScreen } from './CallsignScreen';
import { CallsignSetting } from './CallsignSetting';

type User = components['schemas']['User'];
const signIn = () =>
  useAccount.setState({ user: { id: 'u-me', email: 'me@test', email_confirmed: true, public_id: 'MEME-2345', date_joined: '2026-01-01T00:00:00Z', subscription: null } as User });

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

beforeEach(() => {
  jest.clearAllMocks();
  useProfile.setState(DEFAULT_PROFILE);
  useAccount.setState(DEFAULT_ACCOUNT);
});

describe('CallsignSetting', () => {
  it('says under the field that it is the default, with a per-mission one possible', async () => {
    await renderWithProviders(<CallsignSetting />);
    expect(screen.getByText(CALLSIGN_DEFAULT_LINE)).toBeTruthy();
  });
});

describe('CallsignScreen', () => {
  it('explains what the callsign is for', async () => {
    await renderWithProviders(<CallsignScreen />);
    expect(screen.getByRole('header', { name: 'Choose your callsign' })).toBeTruthy();
    expect(screen.getByTestId('callsign-explainer')).toHaveTextContent(/team sees it.*change it any time in Settings/);
  });

  it('counts as answered once shown, so swiping it away does not bring it back', async () => {
    await renderWithProviders(<CallsignScreen />);
    expect(useProfile.getState().callsignPrompted).toBe(true);
  });

  it('saves a valid callsign in capitals and closes', async () => {
    await renderWithProviders(<CallsignScreen />);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    expect(screen.getByTestId('callsign-rule')).toHaveTextContent('Up to 16 letters, numbers, spaces or hyphens');
    expect(screen.getByTestId('callsign-rule').props.className).not.toContain('text-danger');
    await fireEvent.changeText(screen.getByLabelText('Callsign'), 'viper_6');
    expect(screen.getByTestId('callsign-rule').props.className).toContain('text-danger');
    expect(save).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Callsign'), 'viper 6');
    await fireEvent.press(save);
    expect(useProfile.getState().callsign).toBe('VIPER 6');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('closes with Not now and keeps the callsign as it was', async () => {
    useProfile.getState().setCallsign('HAWK');
    await renderWithProviders(<CallsignScreen />);
    expect(screen.getByLabelText('Callsign').props.value).toBe('HAWK');
    await fireEvent.changeText(screen.getByLabelText('Callsign'), 'VIPER');
    await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
    expect(useProfile.getState().callsign).toBe('HAWK');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('signed in: an empty callsign is refused, saying why', async () => {
    signIn();
    useProfile.getState().setCallsign('HAWK');
    await renderWithProviders(<CallsignScreen />);
    await fireEvent.changeText(screen.getByLabelText('Callsign'), '');
    expect(screen.getByTestId('callsign-rule')).toHaveTextContent(CALLSIGN_REQUIRED);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    await fireEvent(screen.getByLabelText('Callsign'), 'submitEditing');
    expect(useProfile.getState().callsign).toBe('HAWK');
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('signed out: an empty field says the rule, as before', async () => {
    useProfile.getState().setCallsign('HAWK');
    await renderWithProviders(<CallsignScreen />);
    await fireEvent.changeText(screen.getByLabelText('Callsign'), '');
    expect(screen.getByTestId('callsign-rule')).toHaveTextContent('Up to 16 letters, numbers, spaces or hyphens');
  });
});

describe('CallsignSetting', () => {
  it('signed in: emptying the callsign is refused with the reason, and the callsign stays', async () => {
    signIn();
    useProfile.getState().setCallsign('HAWK');
    await renderWithProviders(<CallsignSetting />);
    await fireEvent.changeText(screen.getByLabelText('Callsign'), '  ');
    await fireEvent(screen.getByLabelText('Callsign'), 'blur');
    expect(useProfile.getState().callsign).toBe('HAWK');
    expect(screen.getByText(CALLSIGN_REQUIRED)).toBeTruthy();
    expect(useAccount.getState().pendingCallsigns).toEqual({});
  });

  it('signed out: emptying the callsign clears it, as before', async () => {
    useProfile.getState().setCallsign('HAWK');
    await renderWithProviders(<CallsignSetting />);
    await fireEvent.changeText(screen.getByLabelText('Callsign'), '');
    await fireEvent(screen.getByLabelText('Callsign'), 'blur');
    expect(useProfile.getState().callsign).toBeNull();
    expect(screen.queryByText(CALLSIGN_REQUIRED)).toBeNull();
  });
});
