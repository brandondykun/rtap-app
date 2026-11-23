import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { AccountFileError, openAccountOnPhone } from '@/features/account/phone-switch';
import type { components } from '@/lib/api/schema';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts, type PhoneAccount } from '@/stores/phone-accounts';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import { PhoneAccountPicker } from './PhoneAccountPicker';

jest.mock('@/features/account/phone-switch', () => {
  const actual = jest.requireActual('@/features/account/phone-switch');
  return { ...actual, openAccountOnPhone: jest.fn() };
});
const mockOpen = openAccountOnPhone as jest.Mock;

const A: PhoneAccount = { userId: 'a', publicId: 'AAAA-1111', callsign: 'WHITE RABBIT', email: 'a@email.com', file: 'rtap.db' };
const B: PhoneAccount = { userId: 'b', publicId: 'BBBB-2222', callsign: 'BLUE FOX', email: 'b@email.com', file: 'rtap-b.db' };

beforeEach(() => {
  useAccount.setState(DEFAULT_ACCOUNT);
  usePhoneAccounts.setState({ ...DEFAULT_PHONE_ACCOUNTS, accounts: [A, B], openUserId: 'a' });
  useToast.setState({ toast: null });
  mockOpen.mockReset();
  mockOpen.mockResolvedValue({ switched: true });
});

describe('PhoneAccountPicker', () => {
  it('hidden with one account', async () => {
    usePhoneAccounts.setState({ accounts: [A] });
    await renderWithProviders(<PhoneAccountPicker />);
    expect(screen.queryByText('MISSIONS OF')).toBeNull();
  });

  it('hidden while signed in', async () => {
    useAccount.setState({ user: { id: 'a' } as components['schemas']['User'] });
    await renderWithProviders(<PhoneAccountPicker />);
    expect(screen.queryByText('MISSIONS OF')).toBeNull();
  });

  it('signed out with two accounts: shows whose missions are open and switches to the other', async () => {
    await renderWithProviders(<PhoneAccountPicker />);
    expect(screen.getByText('MISSIONS OF')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Missions of WHITE RABBIT. Choose account' }));
    expect(screen.queryByRole('button', { name: "Open WHITE RABBIT's missions" })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: "Open BLUE FOX's missions" }));
    expect(mockOpen).toHaveBeenCalledWith('b');
    await waitFor(() => expect(screen.queryByRole('button', { name: "Open BLUE FOX's missions" })).toBeNull());
    expect(useToast.getState().toast).toBeNull();
  });

  it('ignores a second tap while switching', async () => {
    mockOpen.mockReturnValue(new Promise(() => {}));
    await renderWithProviders(<PhoneAccountPicker />);
    await fireEvent.press(screen.getByRole('button', { name: 'Missions of WHITE RABBIT. Choose account' }));
    const row = screen.getByRole('button', { name: "Open BLUE FOX's missions" });
    await fireEvent.press(row);
    await fireEvent.press(screen.getByRole('button', { name: "Open BLUE FOX's missions" }));
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });

  it("a file that won't open shows the error toast", async () => {
    mockOpen.mockRejectedValue(new AccountFileError(new Error('x')));
    await renderWithProviders(<PhoneAccountPicker />);
    await fireEvent.press(screen.getByRole('button', { name: 'Missions of WHITE RABBIT. Choose account' }));
    await fireEvent.press(screen.getByRole('button', { name: "Open BLUE FOX's missions" }));
    await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: 'error', message: "Couldn't open this account's missions on this phone. Try again." }));
  });

  it('an account without a callsign is listed by its email', async () => {
    usePhoneAccounts.setState({ accounts: [A, { ...B, callsign: '' }] });
    await renderWithProviders(<PhoneAccountPicker />);
    await fireEvent.press(screen.getByRole('button', { name: 'Missions of WHITE RABBIT. Choose account' }));
    expect(screen.getByRole('button', { name: "Open b@email.com's missions" })).toBeTruthy();
  });
});
