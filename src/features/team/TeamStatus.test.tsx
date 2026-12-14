import { screen } from '@testing-library/react-native';

import { TEAM_MENU } from '@/features/live/messages';
import { renderWithProviders } from '@/test-utils/render';

import { TeamStatus } from './TeamStatus';

describe('TeamStatus', () => {
  it("builds the full statuses from Active and the detail, so the row's screen-reader value matches what shows", () => {
    expect(TEAM_MENU.mapOpen).toBe(`${TEAM_MENU.active} · ${TEAM_MENU.mapOpenDetail}`);
    expect(TEAM_MENU.background).toBe(`${TEAM_MENU.active} · ${TEAM_MENU.backgroundDetail}`);
    expect(TEAM_MENU.sharing).toBe(`${TEAM_MENU.active} · ${TEAM_MENU.sharingDetail}`);
  });

  it('shows Active and its detail when active, and the plain text otherwise', async () => {
    await renderWithProviders(<TeamStatus detail={TEAM_MENU.backgroundDetail} />);
    expect(screen.getByText(TEAM_MENU.background)).toBeTruthy();
    expect(screen.getByText(TEAM_MENU.active)).toBeTruthy();
    await renderWithProviders(<TeamStatus text="Not sharing their location" />);
    expect(screen.getByText('Not sharing their location')).toBeTruthy();
    expect(screen.queryByTestId('team-status-active')).toBeNull();
  });

  it('says how many join requests wait, after Manage team', () => {
    expect(TEAM_MENU.requestsWaiting(1)).toBe('1 request waiting');
    expect(TEAM_MENU.requestsWaiting(3)).toBe('3 requests waiting');
  });
});
