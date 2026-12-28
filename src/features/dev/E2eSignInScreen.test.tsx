import { render, screen, waitFor } from '@testing-library/react-native';

import { afterSignIn } from '@/features/account/after-sign-in';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';

import { fetchE2eSession } from './e2e-sign-in';
import { E2eSignInScreen } from './E2eSignInScreen';

const mockRouter = { replace: jest.fn() };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  get router() {
    return mockRouter;
  },
}));
jest.mock('@/features/account/after-sign-in', () => ({
  afterSignIn: jest.fn(async () => {}),
}));
jest.mock('./e2e-sign-in', () => ({
  ...jest.requireActual('./e2e-sign-in'),
  fetchE2eSession: jest.fn(),
}));
const mockConfirm = jest.fn(async () => true);
jest.mock('@/features/account/use-combine-confirm', () => ({
  useCombineConfirm: () => ({ confirm: mockConfirm }),
}));

const AUTH = {
  user: {
    id: '6f1c2a40-0000-4000-8000-000000000001',
    email: 'tester@example.com',
    preferred_callsign: 'TESTER 1',
  },
  tokens: {
    access: 'a.b.c',
    refresh: 'r-1',
    access_expires_at: '2026-12-27T10:00:00Z',
    refresh_expires_at: '2027-01-27T10:00:00Z',
  },
};

const REFRESH = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';
const API = 'https://staging-api.example.com';

beforeEach(() => {
  jest.mocked(fetchE2eSession).mockReset();
  jest.mocked(fetchE2eSession).mockResolvedValue(AUTH as unknown as Awaited<ReturnType<typeof fetchE2eSession>>);
  useProfile.setState(DEFAULT_PROFILE);
  jest.mocked(afterSignIn).mockClear();
  jest.mocked(afterSignIn).mockImplementation(async () => {});
  mockRouter.replace.mockClear();
});

it("signs in with the link's refresh token and finishes as a sign-in from the welcome (welcome marked seen), asking as Sign in does before the device's missions join", async () => {
  await render(<E2eSignInScreen refresh={REFRESH} channel="preview" apiUrl="https://staging-api.example.com" />);
  await waitFor(() => expect(afterSignIn).toHaveBeenCalledWith(AUTH, 'welcome', 2, mockConfirm));
  expect(fetchE2eSession).toHaveBeenCalledWith(REFRESH, API);
  expect(fetchE2eSession).toHaveBeenCalledTimes(1);
  expect(afterSignIn).toHaveBeenCalledTimes(1);
  expect(useProfile.getState().landingSeen).toBe(true);
});

it.each([
  ['the production channel', 'production', 'https://staging-api.example.com'],
  ['the production API', 'preview', 'https://api.rtap.app'],
])('goes home without signing in on %s', async (_, channel, apiUrl) => {
  await render(<E2eSignInScreen refresh={REFRESH} channel={channel} apiUrl={apiUrl} />);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
  expect(afterSignIn).not.toHaveBeenCalled();
  expect(fetchE2eSession).not.toHaveBeenCalled();
  expect(useProfile.getState().landingSeen).toBe(false);
});

it('says so when the link holds no refresh token', async () => {
  await render(<E2eSignInScreen refresh="nonsense" channel="preview" apiUrl={API} />);
  expect(await screen.findByText("Test sign-in link failed: refresh (8 characters) isn't a token.")).toBeTruthy();
  expect(fetchE2eSession).not.toHaveBeenCalled();
  expect(afterSignIn).not.toHaveBeenCalled();
});

it('says so when the server refuses the refresh token', async () => {
  jest.mocked(fetchE2eSession).mockRejectedValueOnce(new Error('the refresh answered 401.'));
  await render(<E2eSignInScreen refresh={REFRESH} channel="preview" apiUrl={API} />);
  expect(await screen.findByText('Test sign-in link failed: the refresh answered 401.')).toBeTruthy();
  expect(afterSignIn).not.toHaveBeenCalled();
  expect(useProfile.getState().landingSeen).toBe(false);
});

it('says so when finishing the sign-in fails', async () => {
  jest.mocked(afterSignIn).mockRejectedValueOnce(new Error('keychain'));
  await render(<E2eSignInScreen refresh={REFRESH} channel="preview" apiUrl="https://staging-api.example.com" />);
  expect(await screen.findByText('Test sign-in link failed: keychain')).toBeTruthy();
});
