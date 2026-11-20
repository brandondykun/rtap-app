// Not beside the route: every file under src/app is a route to Expo Router.
import { fireEvent, screen } from '@testing-library/react-native';

import SignInRoute from '@/app/account/sign-in';
import MissionsRoute from '@/app/index';
import WelcomeRoute from '@/app/welcome';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { renderWithProviders } from '@/test-utils/render';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn() };
const mockParams: { current: Record<string, string> } = { current: {} };
jest.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => (jest.requireActual('react') as typeof import('react')).createElement(jest.requireActual('react-native').Text, null, `redirect ${href}`),
  useRouter: () => mockRouter,
  get router() {
    return mockRouter;
  },
  useLocalSearchParams: () => mockParams.current,
}));
jest.mock('@/features/missions/MissionsScreen', () => ({ MissionsScreen: () => (jest.requireActual('react') as typeof import('react')).createElement(jest.requireActual('react-native').Text, null, 'missions') }));

beforeEach(() => {
  useProfile.setState(DEFAULT_PROFILE);
  useAccount.setState(DEFAULT_ACCOUNT);
  for (const fn of Object.values(mockRouter)) fn.mockClear();
  mockParams.current = {};
});

describe('the app\'s first screen', () => {
  it('is the landing screen until Get started', async () => {
    await renderWithProviders(<MissionsRoute />);
    expect(screen.getByText('redirect /welcome')).toBeTruthy();
  });

  it('is the missions once the landing was seen', async () => {
    useProfile.getState().markLandingSeen();
    await renderWithProviders(<MissionsRoute />);
    expect(screen.getByText('missions')).toBeTruthy();
    expect(screen.queryByText(/redirect/)).toBeNull();
  });
});

describe('first launch with accounts', () => {
  it('Get started marks the landing seen and opens Sign in for the welcome', async () => {
    await renderWithProviders(<WelcomeRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'Get started' }));
    expect(useProfile.getState().landingSeen).toBe(true);
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/account/sign-in', params: { from: 'welcome' } });
  });

  it('Continue without an account goes on to the missions as before, the callsign card still to come, with no account', async () => {
    useProfile.getState().markLandingSeen();
    mockParams.current = { from: 'welcome' };
    await renderWithProviders(<SignInRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue without an account' }));
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
    expect(useAccount.getState().user).toBeNull();
    expect(useProfile.getState()).toMatchObject({ landingSeen: true, callsign: DEFAULT_PROFILE.callsign, callsignPrompted: DEFAULT_PROFILE.callsignPrompted });
    await screen.unmount();
    await renderWithProviders(<MissionsRoute />);
    expect(screen.getByText('missions')).toBeTruthy();
  });

  it('Sign in opened with no `from` (the menu) closes with back', async () => {
    await renderWithProviders(<SignInRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue without an account' }));
    expect(mockRouter.back).toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});
