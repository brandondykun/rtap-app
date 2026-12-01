import { fireEvent, screen, within } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { EmptyMissions } from './EmptyMissions';
import { HelpScreen } from './HelpScreen';
import { JoinSignInSheet } from './JoinSignInSheet';
import { ShareNudge } from './ShareNudge';
import { HELP_SECTIONS, HOST_STEPS, JOIN_SIGN_IN, JOIN_TEXT, plainText, WAYS } from './steps';

const mockRouter = { back: jest.fn(), push: jest.fn() };
const mockNavigation = { setOptions: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useNavigation: () => mockNavigation }));
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0);
    return 0;
  });
});

describe('EmptyMissions', () => {
  it('says what a mission is, then two ways in, Create mission and Join a mission, and a link to How RTAP works', async () => {
    const p = { onCreate: jest.fn(), onJoin: jest.fn(), onHelp: jest.fn() };
    await renderWithProviders(<EmptyMissions {...p} />);
    expect(screen.getByText('No missions yet')).toBeTruthy();
    // Nothing more all at once: the ways, the steps and joining's details are in Help.
    expect(screen.queryByText('WAYS TO USE RTAP')).toBeNull();
    expect(screen.queryByTestId('step-1')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Create mission' }));
    expect(p.onCreate).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Join a mission' }));
    expect(p.onJoin).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('link', { name: 'How RTAP works' }));
    expect(p.onHelp).toHaveBeenCalled();
  });
});

describe('ShareNudge', () => {
  it('says the next step, with its button and a ✕', async () => {
    const p = { text: 'Sign in to share Op Iron with your team.', action: 'Sign in', onPress: jest.fn(), onDismiss: jest.fn() };
    await renderWithProviders(<ShareNudge {...p} />);
    expect(screen.getByText(p.text)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(p.onPress).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(p.onDismiss).toHaveBeenCalled();
  });
});

describe('JoinSignInSheet', () => {
  it('says joining needs a free account; Sign in opens in its place', async () => {
    await renderWithProviders(<JoinSignInSheet />);
    expect(screen.getByText(JOIN_SIGN_IN.message)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(mockNavigation.setOptions).toHaveBeenCalledWith({ animation: 'none' });
    expect(mockRouter.back).toHaveBeenCalled();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/sign-in', params: { from: 'menu' } });
  });

  it('How RTAP works opens Help in its place', async () => {
    await renderWithProviders(<JoinSignInSheet />);
    await fireEvent.press(screen.getByRole('button', { name: 'How RTAP works' }));
    expect(mockRouter.back).toHaveBeenCalled();
    expect(mockRouter.push).toHaveBeenCalledWith('/help');
  });
});

describe('HelpScreen', () => {
  it('repeats the steps, how to join, and explains plans, when sharing stops and missions on this device', async () => {
    await renderWithProviders(<HelpScreen />);
    const help = within(screen.getByTestId('help'));
    // The ways to use RTAP, each with what it needs: on your own nothing, joining a free account, hosting a plan.
    expect(WAYS.map((w) => help.getByTestId(`way-${w.key}`).props.accessibilityLabel)).toEqual([
      'On your own: Missions on this device, offline. Needs: Free',
      'Join a team: Scan their code. Needs: Free account',
      'Host a team: Share your mission. Needs: Plan',
    ]);
    expect(HOST_STEPS.map((step) => step.title)).toEqual(['Create a mission', 'Sign in or create an account', 'Start sharing', 'Bring your team in']);
    for (const [i, step] of HOST_STEPS.entries()) expect(help.getByTestId(`step-${i + 1}`)).toHaveTextContent(plainText(step.text), { exact: false });
    expect(help.getByText(JOIN_TEXT)).toBeTruthy();
    for (const section of HELP_SECTIONS) expect(help.getByText(section.text)).toBeTruthy();
  });

  it('names itself in the top bar, in place of RTAP and the eyebrow', async () => {
    await renderWithProviders(<HelpScreen />);
    expect(within(screen.getByTestId('auth-top')).getByText('Help')).toBeTruthy();
    expect(screen.queryByText('RTAP')).toBeNull();
    expect(screen.queryByText(/◆/)).toBeNull();
  });
});
