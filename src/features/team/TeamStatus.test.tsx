import { screen } from '@testing-library/react-native';

import { TEAM_MENU } from '@/features/live/messages';
import { renderWithProviders } from '@/test-utils/render';

import { statusMark, TeamStatus } from './TeamStatus';

describe('TeamStatus', () => {
  it('leads each marker state with its mark: green dot or ring while active, grey once last seen, off when not sharing', () => {
    expect(statusMark('live')).toBe('active');
    expect(statusMark('background')).toBe('active-background');
    expect(statusMark('stale-live')).toBe('seen');
    expect(statusMark('stale-background')).toBe('seen-background');
    expect(statusMark('none')).toBe('off');
  });

  it("builds the full statuses from Active and the detail, so the row's screen-reader value matches what shows", () => {
    expect(TEAM_MENU.mapOpen).toBe(`${TEAM_MENU.active} · ${TEAM_MENU.mapOpenDetail}`);
    expect(TEAM_MENU.background).toBe(`${TEAM_MENU.active} · ${TEAM_MENU.backgroundDetail}`);
    expect(TEAM_MENU.sharing).toBe(`${TEAM_MENU.active} · ${TEAM_MENU.sharingDetail}`);
  });

  it('shows Active and its detail when active, and the plain text otherwise', async () => {
    await renderWithProviders(<TeamStatus mark="active-background" detail={TEAM_MENU.backgroundDetail} />);
    expect(screen.getByText(TEAM_MENU.background)).toBeTruthy();
    expect(screen.getByText(TEAM_MENU.active)).toBeTruthy();
    await renderWithProviders(<TeamStatus mark="seen" text="Last seen 3 min ago" />);
    expect(screen.getByText('Last seen 3 min ago')).toBeTruthy();
  });

  it('counts members in the header label', () => {
    expect(TEAM_MENU.countLabel(1)).toBe('1 member');
    expect(TEAM_MENU.countLabel(5)).toBe('5 members');
  });
});
