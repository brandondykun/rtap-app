import { fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { JoinChoiceSheet } from './JoinChoiceSheet';
import { JOIN_CHOICE } from './messages';

const mockRouter = { back: jest.fn(), push: jest.fn() };
const mockNavigation = { setOptions: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useNavigation: () => mockNavigation }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0);
    return 0;
  });
});
afterEach(() => jest.restoreAllMocks());

describe('JoinChoiceSheet', () => {
  it('offers both ways in: Scan QR code and Enter code', async () => {
    await renderWithProviders(<JoinChoiceSheet />);
    expect(screen.getByRole('header', { name: JOIN_CHOICE.title })).toBeTruthy();
    expect(screen.getByText(JOIN_CHOICE.message)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Scan QR code' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Enter code' })).toBeTruthy();
  });

  it('Scan QR code opens the scanner in its place', async () => {
    await renderWithProviders(<JoinChoiceSheet />);
    await fireEvent.press(screen.getByRole('button', { name: 'Scan QR code' }));
    expect(mockNavigation.setOptions).toHaveBeenCalledWith({ animation: 'none' });
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/scan', params: { want: 'mission' } });
  });

  it('Enter code opens the code sheet in its place, with no camera needed', async () => {
    await renderWithProviders(<JoinChoiceSheet />);
    await fireEvent.press(screen.getByRole('button', { name: 'Enter code' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/join-code', params: { from: 'choice' } });
  });

  it('opens one thing however many taps', async () => {
    await renderWithProviders(<JoinChoiceSheet />);
    await fireEvent.press(screen.getByRole('button', { name: 'Enter code' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Scan QR code' }));
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
  });
});
