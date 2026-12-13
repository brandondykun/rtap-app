import { fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { InviteChoiceSheet } from './InviteChoiceSheet';
import { openScanner } from './open-scanner';

const M = 'mission-1';
const mockRouter = { back: jest.fn(), push: jest.fn() };
const mockNavigation = { setOptions: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useNavigation: () => mockNavigation }));
jest.mock('./open-scanner', () => ({ openScanner: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0);
    return 0;
  });
});
afterEach(() => jest.restoreAllMocks());

describe('InviteChoiceSheet', () => {
  it("offers the two ways in the app's words: Scan their code and Enter ID", async () => {
    await renderWithProviders(<InviteChoiceSheet missionId={M} />);
    expect(screen.getByRole('header', { name: 'Invite someone' })).toBeTruthy();
    expect(screen.getByText('Scan their code')).toBeTruthy();
    expect(screen.getByText('Enter ID')).toBeTruthy();
  });

  it('Scan their code opens the scanner for a person code, in its place', async () => {
    await renderWithProviders(<InviteChoiceSheet missionId={M} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Invite by scanning a code' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(openScanner).toHaveBeenCalledWith('person', M);
  });

  it('Enter ID opens Invite by ID for this mission, in its place', async () => {
    await renderWithProviders(<InviteChoiceSheet missionId={M} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Invite by ID' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/team/invite/[missionId]', params: { missionId: M } });
  });

  it('opens one thing however many taps', async () => {
    await renderWithProviders(<InviteChoiceSheet missionId={M} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Invite by ID' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Invite by scanning a code' }));
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
    expect(openScanner).not.toHaveBeenCalled();
  });
});
