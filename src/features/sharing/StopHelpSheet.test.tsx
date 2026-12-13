import { fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { StopHelpSheet } from './StopHelpSheet';

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

describe('StopHelpSheet', () => {
  it("says what Stop everyone's location sharing does, for the owner about to use it", async () => {
    await renderWithProviders(<StopHelpSheet />);
    expect(screen.getByRole('header', { name: "Stop everyone's location sharing" })).toBeTruthy();
    expect(
      screen.getByText(
        "Turns Your location off for everyone in this mission, you included. Sharing doesn't end: your team still sees changes to the map. Members see a notice and can turn theirs back on.",
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });
});
