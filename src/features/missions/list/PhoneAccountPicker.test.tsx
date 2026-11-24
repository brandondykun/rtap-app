import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { View } from 'react-native';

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

let mockDims = { width: 390, height: 844, scale: 2, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

const A: PhoneAccount = { userId: 'a', publicId: 'AAAA-1111', callsign: 'WHITE RABBIT', email: 'a@email.com', file: 'rtap.db' };
const B: PhoneAccount = { userId: 'b', publicId: 'BBBB-2222', callsign: 'BLUE FOX', email: 'b@email.com', file: 'rtap-b.db' };

const TRIGGER = 'Missions of a@email.com, WHITE RABBIT. Choose account';
const ROW_A = 'Open missions of a@email.com, WHITE RABBIT';
const ROW_B = 'Open missions of b@email.com, BLUE FOX';

// Jest has no layout: the trigger sits at a fixed place on screen.
let measure: jest.SpyInstance | undefined;

beforeEach(() => {
  mockDims = { width: 390, height: 844, scale: 2, fontScale: 1 };
  useAccount.setState(DEFAULT_ACCOUNT);
  usePhoneAccounts.setState({ ...DEFAULT_PHONE_ACCOUNTS, accounts: [A, B], openUserId: 'a' });
  useToast.setState({ toast: null });
  mockOpen.mockReset();
  mockOpen.mockResolvedValue({ switched: true });
});

afterEach(() => {
  measure?.mockRestore();
  measure = undefined;
});

const lines = (el: Parameters<typeof within>[0]) =>
  within(el)
    .getAllByText(/./)
    .map((t) => t.props.children)
    .filter((c) => typeof c === 'string');

async function openList() {
  await fireEvent.press(screen.getByRole('button', { name: TRIGGER }));
}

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

  it('a label row of MISSIONS OF and the account count, hidden from screen readers', async () => {
    usePhoneAccounts.setState({ accounts: [A, B] });
    await renderWithProviders(<PhoneAccountPicker />);
    expect(screen.getByText('MISSIONS OF', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('2 ACCOUNTS', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('MISSIONS OF')).toBeNull();
    expect(screen.queryByText('2 ACCOUNTS')).toBeNull();
    const toggle = screen.getByRole('button', { name: TRIGGER });
    expect(within(toggle).queryByText('MISSIONS OF', { includeHiddenElements: true })).toBeNull();
  });

  it('the trigger shows the open account: initials, the email, then the callsign', async () => {
    await renderWithProviders(<PhoneAccountPicker />);
    const toggle = screen.getByRole('button', { name: TRIGGER });
    expect(toggle.props.accessibilityState).toMatchObject({ expanded: false });
    expect(lines(toggle)).toEqual(['WR', 'a@email.com', 'WHITE RABBIT']);
    expect(within(toggle).getByText('a@email.com').props.className).toContain('font-bold');
  });

  it('opening lists every account, the open one selected with a check', async () => {
    await renderWithProviders(<PhoneAccountPicker />);
    await openList();
    expect(screen.getByRole('button', { name: TRIGGER }).props.accessibilityState).toMatchObject({ expanded: true });
    const rowA = screen.getByRole('button', { name: ROW_A });
    const rowB = screen.getByRole('button', { name: ROW_B });
    expect(rowA.props.accessibilityState).toMatchObject({ selected: true });
    expect(rowB.props.accessibilityState).toMatchObject({ selected: false });
    expect(within(rowA).getByTestId('account-picker-check')).toBeTruthy();
    expect(within(rowB).queryByTestId('account-picker-check')).toBeNull();
    expect(lines(rowB)).toEqual(['BF', 'b@email.com', 'BLUE FOX']);
  });

  it('places the list under the trigger, as wide as it', async () => {
    measure = jest.spyOn(View.prototype as never, 'measureInWindow' as never).mockImplementation(((cb: (x: number, y: number, w: number, h: number) => void) =>
      cb(20, 130, 350, 56)) as never);
    await renderWithProviders(<PhoneAccountPicker />);
    await openList();
    const list = screen.getByTestId('account-picker-list');
    await waitFor(() => expect(list.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ left: 20, top: 192, width: 350 })])));
  });

  describe('many accounts', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ ...B, userId: `u${i}`, email: `user${i}@email.com`, file: `rtap-u${i}.db` }));

    it('the list stops above the bottom of the screen and scrolls the rest', async () => {
      mockDims = { width: 844, height: 390, scale: 2, fontScale: 1 };
      usePhoneAccounts.setState({ accounts: many, openUserId: 'u0' });
      measure = jest.spyOn(View.prototype as never, 'measureInWindow' as never).mockImplementation(((cb: (x: number, y: number, w: number, h: number) => void) =>
        cb(16, 120, 240, 44)) as never);
      await renderWithProviders(<PhoneAccountPicker compact />);
      await fireEvent.press(screen.getByRole('button', { name: 'Missions of user0@email.com, BLUE FOX. Choose account' }));
      const scroll = screen.getByTestId('account-picker-scroll');
      // Room below: 390 high, list top 120 + 44 + gap; less the bottom margin and the card's 1 pt border top and bottom.
      const top = 120 + 44 + 6;
      await waitFor(() => expect(scroll.props.style).toEqual(expect.objectContaining({ maxHeight: 390 - top - 16 - 2 })));
      expect(screen.getAllByRole('button', { name: /^Open missions of/ })).toHaveLength(25);
    });

    it('opens scrolled to the open account when it is further down', async () => {
      usePhoneAccounts.setState({ accounts: many, openUserId: 'u20' });
      await renderWithProviders(<PhoneAccountPicker />);
      await fireEvent.press(screen.getByRole('button', { name: 'Missions of user20@email.com, BLUE FOX. Choose account' }));
      const row = screen.getByRole('button', { name: 'Open missions of user20@email.com, BLUE FOX' });
      await fireEvent(row, 'layout', { nativeEvent: { layout: { x: 5, y: 1100, width: 340, height: 54 } } });
      expect(screen.getByTestId('account-picker-scroll').props.contentOffset).toEqual({ x: 0, y: 1100 - 5 });
    });
  });

  it('choosing the open account just closes', async () => {
    await renderWithProviders(<PhoneAccountPicker />);
    await openList();
    await fireEvent.press(screen.getByRole('button', { name: ROW_A }));
    expect(mockOpen).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: ROW_B })).toBeNull();
  });

  it('choosing another account opens its missions and closes', async () => {
    await renderWithProviders(<PhoneAccountPicker />);
    await openList();
    await fireEvent.press(screen.getByRole('button', { name: ROW_B }));
    expect(mockOpen).toHaveBeenCalledWith('b');
    await waitFor(() => expect(screen.queryByRole('button', { name: ROW_B })).toBeNull());
    expect(useToast.getState().toast).toBeNull();
  });

  it('tapping outside closes the list', async () => {
    await renderWithProviders(<PhoneAccountPicker />);
    await openList();
    await fireEvent.press(screen.getByTestId('account-picker-backdrop', { includeHiddenElements: true }));
    expect(screen.queryByRole('button', { name: ROW_B })).toBeNull();
  });

  it('closes when the window changes size (rotation)', async () => {
    await renderWithProviders(<PhoneAccountPicker />);
    await openList();
    expect(screen.getByRole('button', { name: ROW_B })).toBeTruthy();
    mockDims = { width: 844, height: 390, scale: 2, fontScale: 1 };
    // Any render reads the new size (a new accounts array re-renders the picker).
    await act(async () => usePhoneAccounts.setState({ accounts: [A, B] }));
    await waitFor(() => expect(screen.queryByRole('button', { name: ROW_B })).toBeNull());
  });

  it('ignores taps while switching', async () => {
    mockOpen.mockReturnValue(new Promise(() => {}));
    await renderWithProviders(<PhoneAccountPicker />);
    await openList();
    await fireEvent.press(screen.getByRole('button', { name: ROW_B }));
    const row = screen.getByRole('button', { name: ROW_B });
    expect(row.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(row);
    await fireEvent.press(screen.getByRole('button', { name: ROW_A }));
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: ROW_B })).toBeTruthy();
  });

  it("a file that won't open shows the error toast and the rows work again", async () => {
    mockOpen.mockRejectedValue(new AccountFileError(new Error('x')));
    await renderWithProviders(<PhoneAccountPicker />);
    await openList();
    await fireEvent.press(screen.getByRole('button', { name: ROW_B }));
    await waitFor(() => expect(useToast.getState().toast).toMatchObject({ kind: 'error', message: "Couldn't open this account's missions on this device. Try again." }));
    await waitFor(() => expect(screen.getByRole('button', { name: ROW_B }).props.accessibilityState).toMatchObject({ disabled: false }));
    mockOpen.mockResolvedValue({ switched: true });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: ROW_B }));
    });
    expect(mockOpen).toHaveBeenCalledTimes(2);
  });

  it('an account without a callsign shows its email alone and a person icon', async () => {
    usePhoneAccounts.setState({ accounts: [A, { ...B, callsign: '' }] });
    await renderWithProviders(<PhoneAccountPicker />);
    await openList();
    const row = screen.getByRole('button', { name: 'Open missions of b@email.com' });
    expect(lines(row)).toEqual(['b@email.com']);
    expect(within(row).getByTestId('account-avatar-icon')).toBeTruthy();
  });

  it('the open account without a callsign is labelled by its email alone', async () => {
    usePhoneAccounts.setState({ accounts: [{ ...A, callsign: '' }, B] });
    await renderWithProviders(<PhoneAccountPicker />);
    const toggle = screen.getByRole('button', { name: 'Missions of a@email.com. Choose account' });
    expect(lines(toggle)).toEqual(['a@email.com']);
    expect(within(toggle).getByTestId('account-avatar-icon')).toBeTruthy();
  });

  it('two accounts with the same callsign are told apart by their emails', async () => {
    usePhoneAccounts.setState({ accounts: [A, { ...B, callsign: 'WHITE RABBIT' }] });
    await renderWithProviders(<PhoneAccountPicker />);
    await openList();
    expect(screen.getByRole('button', { name: 'Open missions of b@email.com, WHITE RABBIT' })).toBeTruthy();
    expect(screen.getByRole('button', { name: ROW_A })).toBeTruthy();
  });
});
