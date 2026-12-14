import { fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { StopHelpSheet } from './StopHelpSheet';

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

describe('StopHelpSheet', () => {
  it("says what Stop everyone's location sharing does, and to avoid it during a live mission", async () => {
    await renderWithProviders(<StopHelpSheet />);
    expect(screen.getByRole('header', { name: "Stop everyone's location sharing" })).toBeTruthy();
    expect(
      screen.getByText(/^Turns location sharing off for everyone in this mission, you included\. No one sees where anyone else is until they turn theirs back on\.$/),
    ).toBeTruthy();
    expect(screen.getByText(/^Members see a notice and can turn theirs back on\. Sharing doesn't end: your team still sees changes to the map\.$/)).toBeTruthy();
    expect(screen.getByText('Avoid it during a live mission, when your team relies on seeing where everyone is.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });
});
