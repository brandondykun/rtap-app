import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { NO_CONNECTION } from '@/lib/api/errors';
import type { components } from '@/lib/api/schema';
import { saveTokens } from '@/lib/api/tokens';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { CALLSIGN_DEFAULT_LINE } from '@/features/sharing/messages';
import { renderWithProviders } from '@/test-utils/render';

import { NameAndRankScreen } from './NameAndRankScreen';

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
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
  subscription: null,
  subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
  first_name: 'John',
  last_name: 'Smith',
  rank: 'SGT',
};

const fetchMock = jest.fn();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(async () => {
  Object.assign(mockDims, { width: 390, height: 844 });
  secureStore.__store.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: USER });
  await saveTokens({
    access: 'a',
    refresh: 'r',
    access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
  });
  mockRouter.back.mockClear();
});

describe('NameAndRankScreen', () => {
  it('labels each field, in portrait and landscape, so filled fields can be told apart', async () => {
    for (const dims of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      Object.assign(mockDims, dims);
      await renderWithProviders(<NameAndRankScreen />);
      expect(screen.getByText('RANK', { includeHiddenElements: true })).toBeTruthy();
      expect(screen.getByText('FIRST NAME', { includeHiddenElements: true })).toBeTruthy();
      expect(screen.getByText('LAST NAME', { includeHiddenElements: true })).toBeTruthy();
      await screen.unmount();
    }
  });

  it('scrolls when taller than the screen', async () => {
    await renderWithProviders(<NameAndRankScreen />);
    expect(screen.getByTestId('name-and-rank-form-scroll')).toBeTruthy();
  });

  it('is titled Name and rank, prefilled from the user, with the hint', async () => {
    await renderWithProviders(<NameAndRankScreen />);
    expect(screen.getByRole('header', { name: 'Name and rank' })).toBeTruthy();
    expect(screen.getByLabelText('Rank').props.value).toBe('SGT');
    expect(screen.getByLabelText('First name').props.value).toBe('John');
    expect(screen.getByLabelText('Last name').props.value).toBe('Smith');
    expect(screen.getByText('Only people on your missions see these, and anyone you invite or ask to join.')).toBeTruthy();
    expect(screen.getByText(CALLSIGN_DEFAULT_LINE)).toBeTruthy();
  });

  it('opens empty for a user cached before these existed', async () => {
    const { first_name: _f, last_name: _l, rank: _r, ...old } = USER;
    useAccount.setState({ ...DEFAULT_ACCOUNT, user: old as components['schemas']['User'] });
    await renderWithProviders(<NameAndRankScreen />);
    expect(screen.getByLabelText('Rank').props.value).toBe('');
    expect(screen.getByLabelText('First name').props.value).toBe('');
    expect(screen.getByLabelText('Last name').props.value).toBe('');
  });

  it('Save PATCHes the trimmed values, stores the answer, then closes', async () => {
    const answer = { ...USER, rank: 'SSG', first_name: 'Jo', last_name: 'Lee' };
    fetchMock.mockImplementation(async () => json(200, answer));
    await renderWithProviders(<NameAndRankScreen />);
    await fireEvent.changeText(screen.getByLabelText('Rank'), '  SSG ');
    await fireEvent.changeText(screen.getByLabelText('First name'), ' Jo');
    await fireEvent.changeText(screen.getByLabelText('Last name'), 'Lee  ');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    const req = fetchMock.mock.calls[0][0] as Request;
    expect(req.method).toBe('PATCH');
    expect(req.url).toContain('/api/v1/me/');
    expect(await req.clone().json()).toEqual({ rank: 'SSG', first_name: 'Jo', last_name: 'Lee' });
    expect(useAccount.getState().user?.rank).toBe('SSG');
  });

  it('a failed save keeps the sheet open with the reason and the typed values', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('Network request failed')));
    await renderWithProviders(<NameAndRankScreen />);
    await fireEvent.changeText(screen.getByLabelText('First name'), 'Joe');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(NO_CONNECTION)).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(screen.getByLabelText('First name').props.value).toBe('Joe');
    expect(useAccount.getState().user?.first_name).toBe('John');
  });

  it('a rejected field shows the server\'s reason and keeps the sheet open', async () => {
    fetchMock.mockResolvedValue(json(400, { code: 'invalid', detail: 'Invalid input.', fields: { rank: ['Rank can be up to 24 characters.'] } }));
    await renderWithProviders(<NameAndRankScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Rank can be up to 24 characters.')).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Rank').props.value).toBe('SGT');
  });

  it('Cancel closes without saving', async () => {
    await renderWithProviders(<NameAndRankScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // iPhone landscape shows the sheet full screen: no swipe down, and the keyboard covers Cancel.
  it('the ✕ by the title closes it without saving, even with the keyboard up', async () => {
    await renderWithProviders(<NameAndRankScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('landscape puts the three fields in one row, so Cancel and Save fit; portrait stacks them', async () => {
    const portrait = await renderWithProviders(<NameAndRankScreen />);
    expect(screen.getByTestId('name-and-rank-fields').props.className).not.toMatch(/flex-row/);
    await portrait.unmount();
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<NameAndRankScreen />);
    expect(screen.getByTestId('name-and-rank-fields').props.className).toMatch(/(^|\s)flex-row(\s|$)/);
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });
});
