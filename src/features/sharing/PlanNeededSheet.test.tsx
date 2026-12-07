import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { makeTestContext } from '@/lib/db/test-database';
import { renderWithProviders } from '@/test-utils/render';

import { SUBSCRIBE_TO_SHARE } from './messages';
import { PlanNeededSheet } from './PlanNeededSheet';

const mockRouter = { back: jest.fn(), push: jest.fn() };
const mockNavigation = { setOptions: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useNavigation: () => mockNavigation }));
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

beforeEach(() => jest.clearAllMocks());

const show = () => renderWithProviders(<PlanNeededSheet missionId="m1" name="Op Iron" />, makeTestContext());

it('says a subscription or an Op Pass is needed to share the mission, as points', async () => {
  await show();
  expect(screen.getByText('Sharing needs a plan or pass')).toBeTruthy();
  expect(screen.getByText('A subscription shares any of your missions.')).toBeTruthy();
  expect(screen.getByText('An Op Pass shares one mission for 72 hours.')).toBeTruthy();
  expect(screen.getByText('Op Iron starts sharing as soon as you have one.')).toBeTruthy();
});

it('See plans opens Plans in its place, to start this mission once bought', async () => {
  await show();
  await fireEvent.press(screen.getByRole('button', { name: SUBSCRIBE_TO_SHARE.confirm }));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/plans', params: { start: 'm1' } }));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  expect(mockNavigation.setOptions).toHaveBeenCalledWith({ animation: 'none' });
});

it('Not now just closes it', async () => {
  await show();
  await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  expect(mockRouter.push).not.toHaveBeenCalled();
});
