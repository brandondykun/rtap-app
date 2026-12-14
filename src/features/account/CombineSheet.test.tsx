import { act, fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { askCombine } from './combine-ask';
import { CombineSheet } from './CombineSheet';

const mockRouter = { back: jest.fn(), push: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const MESSAGE =
  'This device has 2 missions. Signing in adds them to viper1@ridgeline.team. If the account has synced missions from ' +
  'another device, the two lists will combine.\n\nTo keep them separate, cancel and create a new account instead.';

beforeEach(() => jest.clearAllMocks());

/** The sign-in asks, then the sheet it opens is shown. */
async function ask() {
  const answer = askCombine(mockRouter, 2, 'viper1@ridgeline.team');
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/account/combine', params: { count: '2', email: 'viper1@ridgeline.team' } });
  await renderWithProviders(<CombineSheet count={2} email="viper1@ridgeline.team" />);
  return { answer };
}

describe('CombineSheet', () => {
  it("asks whether the device's missions join the account, naming how many and the account, with Cancel and Add and sign in", async () => {
    await ask();
    expect(screen.getByRole('header', { name: "Add this device's missions to your account?" })).toBeTruthy();
    expect(screen.getByText(MESSAGE)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add and sign in' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('Add and sign in closes the sheet and goes ahead', async () => {
    const { answer } = await ask();
    await fireEvent.press(screen.getByRole('button', { name: 'Add and sign in' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    await expect(answer).resolves.toBe(true);
  });

  it('Cancel closes the sheet and the sign-in stops', async () => {
    const { answer } = await ask();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    await expect(answer).resolves.toBe(false);
  });

  it('swiped away (or the back button): the same as Cancel', async () => {
    const { answer } = await ask();
    await act(async () => screen.unmount());
    expect(mockRouter.back).not.toHaveBeenCalled();
    await expect(answer).resolves.toBe(false);
  });
});
