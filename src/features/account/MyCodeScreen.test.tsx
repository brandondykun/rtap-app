import { fireEvent, screen } from '@testing-library/react-native';

import type { components } from '@/lib/api/schema';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { renderWithProviders } from '@/test-utils/render';

import { MyCodeScreen } from './MyCodeScreen';

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const USER = { id: 'u1', email: 'me@test', email_confirmed: true, public_id: 'VPRC-2345', date_joined: '2026-01-01T00:00:00Z' } as components['schemas']['User'];

beforeEach(() => {
  jest.clearAllMocks();
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER });
});

describe('MyCodeScreen', () => {
  it('shows your QR code with your public ID, says it is yours and how a teammate uses it, and closes with ✕', async () => {
    await renderWithProviders(<MyCodeScreen />);
    expect(screen.getByRole('header', { name: 'My code' })).toBeTruthy();
    expect(screen.getByLabelText('My code, VPRC-2345')).toBeTruthy();
    // The ID stands out: it's what a teammate types when they can't scan.
    expect(screen.getByTestId('my-code-owner')).toHaveTextContent('VPRC-2345');
    expect(screen.getByTestId('my-code-owner').props.className).toContain('text-2xl');
    expect(screen.getByText('Your QR code')).toBeTruthy();
    expect(
      screen.getByText("A teammate scans it in RTAP to invite you to their mission, or types the ID above. Turn your screen brightness up if it won't scan."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('signed out while open: it closes', async () => {
    useAccount.setState({ ...DEFAULT_ACCOUNT, user: null });
    await renderWithProviders(<MyCodeScreen />);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });
});
