import { render, screen, waitFor } from '@testing-library/react-native';

import { afterSignIn } from '@/features/account/after-sign-in';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';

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

beforeEach(() => {
  useProfile.setState(DEFAULT_PROFILE);
  jest.mocked(afterSignIn).mockClear();
  jest.mocked(afterSignIn).mockImplementation(async () => {});
  mockRouter.replace.mockClear();
});

it("signs in with the link and finishes as a sign-in from the welcome (welcome marked seen), asking as Sign in does before the device's missions join", async () => {
  await render(<E2eSignInScreen auth={Buffer.from(JSON.stringify(AUTH), 'utf8').toString('base64url')} channel="preview" apiUrl="https://staging-api.example.com" />);
  await waitFor(() => expect(afterSignIn).toHaveBeenCalledWith(AUTH, 'welcome', 2, mockConfirm));
  expect(afterSignIn).toHaveBeenCalledTimes(1);
  expect(useProfile.getState().landingSeen).toBe(true);
});

it.each([
  ['the production channel', 'production', 'https://staging-api.example.com'],
  ['the production API', 'preview', 'https://api.rtap.app'],
])('goes home without signing in on %s', async (_, channel, apiUrl) => {
  await render(<E2eSignInScreen auth={Buffer.from(JSON.stringify(AUTH), 'utf8').toString('base64url')} channel={channel} apiUrl={apiUrl} />);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
  expect(afterSignIn).not.toHaveBeenCalled();
  expect(useProfile.getState().landingSeen).toBe(false);
});

it('says so when the link holds no sign-in', async () => {
  await render(<E2eSignInScreen auth="nonsense" channel="preview" apiUrl="https://staging-api.example.com" />);
  expect(await screen.findByText("Test sign-in link failed: auth (8 characters) isn't base64url of UTF-8 text.")).toBeTruthy();
  expect(afterSignIn).not.toHaveBeenCalled();
});

it('says so when finishing the sign-in fails', async () => {
  jest.mocked(afterSignIn).mockRejectedValueOnce(new Error('keychain'));
  await render(<E2eSignInScreen auth={Buffer.from(JSON.stringify(AUTH), 'utf8').toString('base64url')} channel="preview" apiUrl="https://staging-api.example.com" />);
  expect(await screen.findByText('Test sign-in link failed: keychain')).toBeTruthy();
});
