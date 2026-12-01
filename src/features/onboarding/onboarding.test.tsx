import { fireEvent, screen, within } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { EmptyMissions } from './EmptyMissions';
import { GetStartedCard } from './GetStartedCard';
import { HelpScreen } from './HelpScreen';
import { GET_STARTED_STEPS, HELP_SECTIONS, HOST_NOTE, HOST_STEPS, JOIN_TEXT, plainText, WAYS } from './steps';

const mockRouter = { back: jest.fn(), push: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

beforeEach(() => jest.clearAllMocks());

describe('EmptyMissions', () => {
  it.each([false, true])('two ways in: host with Create mission, or join with Scan to join; then how hosting works (landscape %s)', async (landscape) => {
    const p = { onCreate: jest.fn(), onScan: jest.fn(), onSignIn: jest.fn() };
    await renderWithProviders(<EmptyMissions {...p} landscape={landscape} />);
    expect(screen.getByText('No missions yet')).toBeTruthy();
    expect(screen.getByText('HOW HOSTING WORKS')).toBeTruthy();
    // Every way to use it, with what it needs: on your own needs nothing, joining a free account, hosting a plan.
    expect(screen.getByText('WAYS TO USE RTAP')).toBeTruthy();
    expect(WAYS.map((w) => screen.getByTestId(`missions-way-${w.key}`).props.accessibilityLabel)).toEqual([
      'On your own: Missions on this device, offline. Needs: Free',
      'Join a team: Scan their code. Needs: Free account',
      'Host a team: Share your mission. Needs: Plan',
    ]);
    expect(screen.getByText(HOST_NOTE)).toBeTruthy();
    expect(HOST_STEPS.map((step) => step.title)).toEqual(['Create a mission', 'Sign in or create an account', 'Start sharing', 'Bring your team in']);
    for (const [i, step] of HOST_STEPS.entries()) {
      expect(screen.getByTestId(`step-${i + 1}`)).toHaveTextContent(new RegExp(step.title));
      expect(screen.getByTestId(`step-${i + 1}`)).toHaveTextContent(plainText(step.text), { exact: false });
    }
    expect(screen.getByText(JOIN_TEXT)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Create mission' }));
    expect(p.onCreate).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Scan to join' }));
    expect(p.onScan).toHaveBeenCalled();
  });

  it('signed out, joining asks to sign in first', async () => {
    const p = { onCreate: jest.fn(), onSignIn: jest.fn() };
    await renderWithProviders(<EmptyMissions {...p} />);
    expect(screen.queryByRole('button', { name: 'Scan to join' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in to join' }));
    expect(p.onSignIn).toHaveBeenCalled();
  });
});

describe('GetStartedCard', () => {
  it('ticks off what is done, counts it, and offers the next step', async () => {
    const next = { label: 'Start sharing Op Iron', icon: 'access-point' as const, onPress: jest.fn() };
    const onDismiss = jest.fn();
    await renderWithProviders(<GetStartedCard done={[true, true, false, false]} next={next} onDismiss={onDismiss} />);
    expect(screen.getByRole('header', { name: 'Get started, 2 of 4 done' })).toHaveTextContent('GET STARTED  ·  2 OF 4');
    expect(screen.getByTestId('step-1').props.accessibilityLabel).toMatch(/^Step 1, done: Create a mission/);
    expect(screen.getByTestId('step-2').props.accessibilityLabel).toMatch(/^Step 2, done: Sign in or create an account/);
    expect(screen.getByTestId('step-3').props.accessibilityLabel).toMatch(/^Step 3: Start sharing/);
    // Only the next step says what it means; a done one is just its title.
    expect(screen.getByTestId('step-1')).not.toHaveTextContent(plainText(GET_STARTED_STEPS[0].text), { exact: false });
    expect(screen.getByTestId('step-3')).toHaveTextContent(plainText(GET_STARTED_STEPS[2].text), { exact: false });
    await fireEvent.press(screen.getByRole('button', { name: 'Start sharing Op Iron' }));
    expect(next.onPress).toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Close Get started' }));
    expect(onDismiss).toHaveBeenCalled();
  });
});

describe('HelpScreen', () => {
  it('repeats the steps, how to join, and explains plans, when sharing stops and missions on this device', async () => {
    await renderWithProviders(<HelpScreen />);
    const help = within(screen.getByTestId('help'));
    for (const step of HOST_STEPS) expect(help.getByText(step.title)).toBeTruthy();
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
