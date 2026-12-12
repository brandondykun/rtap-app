import { fireEvent, screen, within } from '@testing-library/react-native';

import DevTeamRoute from '@/app/dev/team';
import { TEAM_MENU } from '@/features/live/messages';
import { renderWithProviders } from '@/test-utils/render';

import { teamSample } from './team-samples';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  router: { back: () => mockBack() },
  Redirect: ({ href }: { href: string }) => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return <Text>{`redirect ${href}`}</Text>;
  },
}));

describe('Team preview', () => {
  it('shows every marker state on sample members', async () => {
    await renderWithProviders(<DevTeamRoute />);
    expect(await screen.findByLabelText('USER 9 (you)')).toBeTruthy();
    expect(screen.getByLabelText('VIPER 1')).toHaveAccessibilityValue({ text: TEAM_MENU.mapOpen });
    expect(screen.getByLabelText('GHOST 2')).toHaveAccessibilityValue({ text: TEAM_MENU.background });
    expect(screen.getByLabelText('HAWK 3')).toHaveAccessibilityValue({ text: 'Last seen 4 min ago · was in the background' });
    expect(within(screen.getByLabelText('HAWK 3')).getByTestId('team-marker-stale-background')).toBeTruthy();
    expect(screen.getByLabelText('USER 10')).toHaveAccessibilityValue({ text: 'Last seen 2 hr 6 min ago · had the map open' });
    expect(screen.getByLabelText('RAVEN')).toHaveAccessibilityValue({ text: TEAM_MENU.notSharing });
    expect(screen.getByRole('header')).toHaveTextContent('Team 6');
  });

  it('switches to You not sharing and Not running', async () => {
    await renderWithProviders(<DevTeamRoute />);
    await fireEvent.press(await screen.findByRole('button', { name: 'You not sharing' }));
    expect(screen.getByLabelText('USER 9 (you)')).toHaveAccessibilityValue({ text: TEAM_MENU.youNotSharing });
    await fireEvent.press(screen.getByRole('button', { name: 'Not running' }));
    expect(screen.getByText(TEAM_MENU.notRunning)).toBeTruthy();
    expect(screen.getByLabelText('VIPER 1')).toHaveAccessibilityValue({ text: TEAM_MENU.notSharing });
  });

  it('searches the sample members and Close goes back', async () => {
    await renderWithProviders(<DevTeamRoute />);
    await fireEvent.press(await screen.findByLabelText('Open search'));
    await fireEvent.changeText(screen.getByLabelText('Search'), 'ghost');
    expect(screen.getByLabelText('GHOST 2')).toBeTruthy();
    expect(screen.queryByLabelText('VIPER 1')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Close'));
    expect(mockBack).toHaveBeenCalled();
  });

  it('has a long list and a you-only list', () => {
    expect(teamSample('long', 0).memberCount).toBe(30);
    expect(teamSample('solo', 0).rows).toEqual([]);
  });
});
