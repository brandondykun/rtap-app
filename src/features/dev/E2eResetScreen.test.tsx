import { render, screen, waitFor } from '@testing-library/react-native';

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
