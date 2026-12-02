import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import * as api from './api';
import { JoinCodeSheet } from './JoinCodeSheet';

const mockRouter = { back: jest.fn(), dismiss: jest.fn() };
const mockParams: { from?: string } = {};
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockParams }));
jest.mock('./api', () => ({
  ...jest.requireActual('./api'),
  requestToJoin: jest.fn(async () => ({ ok: true, value: { mission_name: 'Op Iron' } })),
  myInvites: jest.fn(async () => ({ ok: true, value: [] })),
  myRequests: jest.fn(async () => ({ ok: true, value: [] })),
}));

const type = async (text: string) => {
  await fireEvent.changeText(screen.getByLabelText('Mission code'), text);
  await fireEvent.press(screen.getByRole('button', { name: 'Request to join' }));
};

beforeEach(() => {
  jest.clearAllMocks();
  delete mockParams.from;
  useToast.setState({ toast: null });
});

describe('JoinCodeSheet', () => {
  it('is the form sheet: its title, the field, where to find the code, Cancel and Request to join', async () => {
    await renderWithProviders(<JoinCodeSheet />);
    expect(screen.getByRole('header', { name: 'Enter mission code' })).toBeTruthy();
    expect(screen.getByText("Ask the host for it: it's under the QR on their Mission code screen.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('sends the code as stored (capitals, no dash), toasts, and closes with the scanner under it', async () => {
    await renderWithProviders(<JoinCodeSheet />);
    await type(' k7mq-4xrt ');
    await waitFor(() => expect(api.requestToJoin).toHaveBeenCalledWith('K7MQ4XRT'));
    await waitFor(() => expect(mockRouter.dismiss).toHaveBeenCalledWith(2));
    expect(useToast.getState().toast).toMatchObject({ message: 'Request sent to Op Iron' });
  });

  it("opened from Join a mission's choice (in its place), sent, it closes alone", async () => {
    mockParams.from = 'choice';
    await renderWithProviders(<JoinCodeSheet />);
    await type('K7MQ4XRT');
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect(mockRouter.dismiss).not.toHaveBeenCalled();
  });

  it('something that is not a code sends nothing and says what one looks like', async () => {
    await renderWithProviders(<JoinCodeSheet />);
    await type('K7MQ-4XR0');
    expect(await screen.findByText('Invalid code. Double check the code and try again.')).toBeTruthy();
    expect(api.requestToJoin).not.toHaveBeenCalled();
    expect(mockRouter.dismiss).not.toHaveBeenCalled();
  });

  it('a code the server does not know (wrong, or reset) says the same: invalid, check it and try again', async () => {
    jest.mocked(api.requestToJoin).mockResolvedValueOnce({ ok: false, error: { code: 'join_code_invalid', message: '' } });
    await renderWithProviders(<JoinCodeSheet />);
    await type('K7MQ4XRT');
    expect(await screen.findByText('Invalid code. Double check the code and try again.')).toBeTruthy();
    expect(mockRouter.dismiss).not.toHaveBeenCalled();
  });

  it('a refusal says why and what to do, and stays open', async () => {
    jest.mocked(api.requestToJoin).mockResolvedValueOnce({ ok: false, error: { code: 'mission_full', message: '', data: { players: 9, seats: 9 } } });
    await renderWithProviders(<JoinCodeSheet />);
    await type('K7MQ4XRT');
    expect(await screen.findByText(/That mission is full \(9 of 9 members\), so you couldn't join\. Ask its host to make room, then tap Request to join again\./)).toBeTruthy();
    expect(mockRouter.dismiss).not.toHaveBeenCalled();
  });
});
