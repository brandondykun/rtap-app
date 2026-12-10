import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { makeTestContext } from '@/lib/db/test-database';
import { useLocationSharing } from '@/stores/location-sharing';
import { renderWithProviders } from '@/test-utils/render';

import { BackgroundExplainSheet } from './BackgroundExplainSheet';
import { backgroundExplainStep } from '../messages';
import { askForAlways } from './permission';

const mockRouter = { back: jest.fn(), push: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('./permission', () => ({ askForAlways: jest.fn(async () => {}) }));
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

beforeEach(() => {
  jest.clearAllMocks();
  useLocationSharing.setState({ askedForAlways: false });
});

const show = () => renderWithProviders(<BackgroundExplainSheet />, makeTestContext());

it('explains why, before the system asks', async () => {
  await show();
  expect(screen.getByText('Share in the background')).toBeTruthy();
  expect(
    screen.getByText("RTAP keeps sharing your location with your team when the app isn't in use, so they can still see you when your screen is locked."),
  ).toBeTruthy();
  expect(screen.getByText('Next, choose Change to Always Allow. If Settings opens instead, tap Location, then Always.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
});

it('Continue closes it and asks for Always, once', async () => {
  await show();
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(askForAlways).toHaveBeenCalledTimes(1));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  expect(useLocationSharing.getState().askedForAlways).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  expect(askForAlways).toHaveBeenCalledTimes(1);
});

it('Not now just closes it, and it is not asked again', async () => {
  await show();
  await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  expect(askForAlways).not.toHaveBeenCalled();
  expect(useLocationSharing.getState().askedForAlways).toBe(true);
});

it('says which choice to make on each platform', () => {
  expect(backgroundExplainStep('ios')).toBe('Next, choose Change to Always Allow. If Settings opens instead, tap Location, then Always.');
  expect(backgroundExplainStep('android')).toBe('On the next screen, choose Allow all the time.');
});
