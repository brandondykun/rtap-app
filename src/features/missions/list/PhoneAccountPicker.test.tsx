import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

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
    expect(screen.queryByText('MISSIONS OF', { includeHiddenElements: true })).toBeNull();
  });

  it('hidden while signed in', async () => {
    useAccount.setState({ user: { id: 'a' } as components['schemas']['User'] });
    await renderWithProviders(<PhoneAccountPicker />);
    expect(screen.queryByText('MISSIONS OF', { includeHiddenElements: true })).toBeNull();
  });

  it('signed out with two accounts: shows whose missions are open and switches to the other', async () => {
    await renderWithProviders(<PhoneAccountPicker />);
    // A label above the dropdown, not inside it.
    const toggle = screen.getByRole('button', { name: 'Missions of a@email.com, WHITE RABBIT. Choose account' });
    // Hidden from screen readers: the button's own label already says whose missions they are.
    expect(screen.getByText('MISSIONS OF', { includeHiddenElements: true })).toBeTruthy();
    expect(within(toggle).queryByText('MISSIONS OF')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Missions of a@email.com, WHITE RABBIT. Choose account' }));
    expect(screen.queryByRole('button', { name: "Open missions of a@email.com, WHITE RABBIT" })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: "Open missions of b@email.com, BLUE FOX" }));
    expect(mockOpen).toHaveBeenCalledWith('b');
    await waitFor(() => expect(screen.queryByRole('button', { name: "Open missions of b@email.com, BLUE FOX" })).toBeNull());
    expect(useToast.getState().toast).toBeNull();
  });

  it('ignores a second tap while switching', async () => {
    mockOpen.mockReturnValue(new Promise(() => {}));
    await renderWithProviders(<PhoneAccountPicker />);
    await fireEvent.press(screen.getByRole('button', { name: 'Missions of a@email.com, WHITE RABBIT. Choose account' }));
    const row = screen.getByRole('button', { name: "Open missions of b@email.com, BLUE FOX" });
    await fireEvent.press(row);
    await fireEvent.press(screen.getByRole('button', { name: "Open missions of b@email.com, BLUE FOX" }));
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });

  it("a file that won't open shows the error toast", async () => {
    mockOpen.mockRejectedValue(new AccountFileError(new Error('x')));
    await renderWithProviders(<PhoneAccountPicker />);
    await fireEvent.press(screen.getByRole('button', { name: 'Missions of a@email.com, WHITE RABBIT. Choose account' }));
    await fireEvent.press(screen.getByRole('button', { name: "Open missions of b@email.com, BLUE FOX" }));
    await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: 'error', message: "Couldn't open this account's missions on this phone. Try again." }));
  });

  it('an account without a callsign is listed by its email', async () => {
    usePhoneAccounts.setState({ accounts: [A, { ...B, callsign: '' }] });
    await renderWithProviders(<PhoneAccountPicker />);
    await fireEvent.press(screen.getByRole('button', { name: 'Missions of a@email.com, WHITE RABBIT. Choose account' }));
    expect(screen.getByRole('button', { name: "Open missions of b@email.com" })).toBeTruthy();
  });

  it('two accounts with the same callsign are told apart by their emails', async () => {
    usePhoneAccounts.setState({ accounts: [A, { ...B, callsign: 'WHITE RABBIT' }] });
    await renderWithProviders(<PhoneAccountPicker />);
    expect(screen.getAllByText('a@email.com')).toHaveLength(1);
    expect(screen.queryByText('b@email.com')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Missions of a@email.com, WHITE RABBIT. Choose account' }));
    expect(screen.getAllByText('a@email.com')).toHaveLength(1);
    expect(screen.getAllByText('b@email.com')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Open missions of b@email.com, WHITE RABBIT' })).toBeTruthy();
  });

  it('the email leads and the callsign sits under it', async () => {
    await renderWithProviders(<PhoneAccountPicker />);
    const toggle = screen.getByRole('button', { name: 'Missions of a@email.com, WHITE RABBIT. Choose account' });
    // The words in order (the chevron icon renders as text too, so only plain strings count).
    const lines = (el: Parameters<typeof within>[0]) => within(el).getAllByText(/./).map((t) => t.props.children).filter((c) => typeof c === 'string');
    expect(lines(toggle)).toEqual(['a@email.com', 'WHITE RABBIT']);
    expect(within(toggle).getByText('a@email.com').props.className).toContain('font-bold');
    await fireEvent.press(toggle);
    const row = screen.getByRole('button', { name: 'Open missions of b@email.com, BLUE FOX' });
    expect(lines(row)).toEqual(['b@email.com', 'BLUE FOX']);
  });

  it('an account without a callsign shows only its email', async () => {
    usePhoneAccounts.setState({ accounts: [A, { ...B, callsign: '' }] });
    await renderWithProviders(<PhoneAccountPicker />);
    await fireEvent.press(screen.getByRole('button', { name: 'Missions of a@email.com, WHITE RABBIT. Choose account' }));
    expect(screen.getAllByText('b@email.com')).toHaveLength(1);
  });

  it('the open account without a callsign is labelled by its email alone', async () => {
    usePhoneAccounts.setState({ accounts: [{ ...A, callsign: '' }, B] });
    await renderWithProviders(<PhoneAccountPicker />);
    expect(screen.getAllByText('a@email.com')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Missions of a@email.com. Choose account' })).toBeTruthy();
  });
});
