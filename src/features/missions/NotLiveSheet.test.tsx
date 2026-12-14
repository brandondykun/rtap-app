import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { copyMission } from '@/features/sharing/copy-mission';
import { useAccount } from '@/stores/account';
import { renderWithProviders } from '@/test-utils/render';

import { NotLiveSheet } from './NotLiveSheet';

const mockRouter = { back: jest.fn(), push: jest.fn() };
const mockNavigation = { setOptions: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useNavigation: () => mockNavigation }));
jest.mock('@/features/sharing/copy-mission', () => ({ copyMission: jest.fn(async () => 'copy-1') }));

const M = 'mission-1';
const MESSAGE =
  "This mission isn't being shared right now, so you can view the map, but you cannot make changes until the host starts sharing again. Make a copy to keep working on your own.";

beforeEach(() => {
  jest.clearAllMocks();
  useAccount.setState({ user: { public_id: 'MEME-2345' } as never });
  jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0);
    return 0;
  });
});
afterEach(() => jest.restoreAllMocks());

describe('NotLiveSheet', () => {
  it('says the mission isn\'t live and why, with a close button, Make a copy and Open', async () => {
    await renderWithProviders(<NotLiveSheet missionId={M} name="Op Shared" />);
    expect(screen.getByRole('header', { name: "Op Shared isn't live" })).toBeTruthy();
    expect(screen.getByText(MESSAGE)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Make a copy' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('Open opens the mission, view only, in its place', async () => {
    await renderWithProviders(<NotLiveSheet missionId={M} name="Op Shared" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Open' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/[missionId]', params: { missionId: M } });
  });

  it('Make a copy copies it as your own mission and opens the copy', async () => {
    await renderWithProviders(<NotLiveSheet missionId={M} name="Op Shared" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Make a copy' }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/missions/[missionId]', params: { missionId: 'copy-1' } }));
    expect(copyMission).toHaveBeenCalledWith(expect.anything(), M, expect.objectContaining({ purpose: 'manual', userPublicId: 'MEME-2345' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('a copy that fails says so, and the sheet stays to try again', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.mocked(copyMission).mockRejectedValueOnce(new Error('disk full'));
    await renderWithProviders(<NotLiveSheet missionId={M} name="Op Shared" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Make a copy' }));
    expect(await screen.findByText("Couldn't make a copy on this device. Tap Make a copy again.")).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});
