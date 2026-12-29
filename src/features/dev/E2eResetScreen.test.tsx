import { render, screen, waitFor } from '@testing-library/react-native';

import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';
import { DEFAULT_TERMS, useTerms } from '@/stores/terms';

import { E2eResetScreen } from './E2eResetScreen';
import { freshInstall } from './fresh-install';

const mockRouter = { replace: jest.fn() };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  get router() {
    return mockRouter;
  },
}));
jest.mock('./fresh-install', () => ({
  freshInstall: jest.fn(async () => ({ failed: [] })),
}));
const mockReload = jest.fn(async () => {});

beforeEach(() => {
  jest.mocked(freshInstall).mockClear();
  jest.mocked(freshInstall).mockImplementation(async () => ({ failed: [] }));
  mockReload.mockClear();
  mockRouter.replace.mockClear();
});

it('puts the app back as just installed, then restarts it (Terms gate and welcome next)', async () => {
  await render(<E2eResetScreen channel="preview" apiUrl="https://staging-api.example.com" reload={mockReload} />);
  await waitFor(() => expect(mockReload).toHaveBeenCalledTimes(1));
  expect(freshInstall).toHaveBeenCalledTimes(1);
  expect(jest.mocked(freshInstall).mock.invocationCallOrder[0]).toBeLessThan(mockReload.mock.invocationCallOrder[0]);
});

it.each([
  ['the production channel', 'production', 'https://staging-api.example.com'],
  ['the production API', 'preview', 'https://api.rtap.app'],
])('goes home and clears nothing on %s', async (_, channel, apiUrl) => {
  await render(<E2eResetScreen channel={channel} apiUrl={apiUrl} reload={mockReload} />);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
  expect(freshInstall).not.toHaveBeenCalled();
  expect(mockReload).not.toHaveBeenCalled();
});

it('says which files it could not clear, and does not restart', async () => {
  jest.mocked(freshInstall).mockResolvedValueOnce({ failed: ['account-1.db'] });
  await render(<E2eResetScreen channel="preview" apiUrl="https://staging-api.example.com" reload={mockReload} />);
  expect(await screen.findByText('Test reset link failed: could not clear account-1.db')).toBeTruthy();
  expect(mockReload).not.toHaveBeenCalled();
});

describe('ready (Missions next, signed out)', () => {
  beforeEach(() => {
    useTerms.setState(DEFAULT_TERMS);
    useProfile.setState(DEFAULT_PROFILE);
  });

  it('clears, then records the first run (Terms agreed, welcome seen, callsign sheet answered), says done and leaves the restart to the flow', async () => {
    await render(<E2eResetScreen ready="1" channel="preview" apiUrl="https://staging-api.example.com" reload={mockReload} />);
    expect(await screen.findByTestId('e2e-reset-done')).toBeTruthy();
    expect(freshInstall).toHaveBeenCalledTimes(1);
    expect(useTerms.getState().agreed).not.toBeNull();
    expect(useProfile.getState()).toMatchObject({ landingSeen: true, callsignPrompted: true, callsign: null });
    expect(mockReload).not.toHaveBeenCalled();
  });

  it('agrees to the copy fetched before the reset, which the reset clears', async () => {
    const fetched = { terms: { kind: 'terms', version: '2099-01-01', title: 'T', body: '' }, privacy: { kind: 'privacy', version: '2099-01-02', title: 'P', body: '' } } as const;
    useTerms.setState({ latest: fetched });
    jest.mocked(freshInstall).mockImplementationOnce(async () => {
      useTerms.setState(DEFAULT_TERMS);
      return { failed: [] };
    });
    await render(<E2eResetScreen ready="1" channel="preview" apiUrl="https://staging-api.example.com" reload={mockReload} />);
    await screen.findByTestId('e2e-reset-done');
    expect(useTerms.getState().agreed).toEqual({ terms: '2099-01-01', privacy: '2099-01-02' });
  });

  it('saves the callsign in the link', async () => {
    await render(<E2eResetScreen ready="1" callsign="viper 2" channel="preview" apiUrl="https://staging-api.example.com" reload={mockReload} />);
    await screen.findByTestId('e2e-reset-done');
    expect(useProfile.getState().callsign).toBe('VIPER 2');
  });

  it('says so for a callsign that is not valid, and is not done', async () => {
    await render(<E2eResetScreen ready="1" callsign="!!" channel="preview" apiUrl="https://staging-api.example.com" reload={mockReload} />);
    expect(await screen.findByText(/Test reset link failed: callsign "!!" is not valid/)).toBeTruthy();
    expect(screen.queryByTestId('e2e-reset-done')).toBeNull();
    expect(mockReload).not.toHaveBeenCalled();
  });
});
