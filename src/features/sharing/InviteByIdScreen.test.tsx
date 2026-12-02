import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import * as api from './api';
import { CALLSIGN_REQUIRED } from './api';
import { takeInvitesChanged } from './invites-changed';
import { InviteByIdScreen } from './InviteByIdScreen';
import { M } from './team-fixtures';

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('./api', () => ({
  ...jest.requireActual('./api'),
  inviteUser: jest.fn(async () => ({ ok: true, value: { invited_user: { public_id: 'HAWK-2345', preferred_callsign: 'HAWK' } } })),
}));

const type = async (text: string) => {
  await fireEvent.changeText(screen.getByLabelText('Public ID'), text);
  await fireEvent.press(screen.getByRole('button', { name: 'Send invite' }));
};

beforeEach(() => {
  jest.clearAllMocks();
  useToast.setState({ toast: null });
});

describe('InviteByIdScreen', () => {
  it('is the form sheet: its title, the field, where to find an ID, Cancel and Send invite', async () => {
    await renderWithProviders(<InviteByIdScreen missionId={M} />);
    expect(screen.getByRole('header', { name: 'Invite by ID' })).toBeTruthy();
    expect(screen.getByText("Ask them for it — it's on their Account screen, under Public ID.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('trims and uppercases the ID, sends the invite, toasts and closes', async () => {
    await renderWithProviders(<InviteByIdScreen missionId={M} />);
    await type('  hawk-2345 ');
    await waitFor(() => expect(api.inviteUser).toHaveBeenCalledWith(M, 'HAWK-2345'));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect(useToast.getState().toast).toMatchObject({ message: 'Invite sent to HAWK' });
    // Team asks for its invites again when it's back on top.
    expect(takeInvitesChanged(M)).toBe(true);
  });

  it('something that is not a public ID sends nothing and says so in place of the hint', async () => {
    await renderWithProviders(<InviteByIdScreen missionId={M} />);
    await type('nope');
    expect(await screen.findByText(/isn't a public ID/)).toBeTruthy();
    expect(screen.queryByText(/Ask them for it/)).toBeNull();
    expect(api.inviteUser).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(takeInvitesChanged(M)).toBe(false);
  });

  it('a refusal says why and stays open with what was typed', async () => {
    jest.mocked(api.inviteUser).mockResolvedValueOnce({ ok: false, error: { code: 'callsign_required', message: 'server text' } });
    await renderWithProviders(<InviteByIdScreen missionId={M} />);
    await type('HAWK-2345');
    expect(await screen.findByText(CALLSIGN_REQUIRED)).toBeTruthy();
    // Kept as typed, in the boxes (the dash is drawn between them, not held).
    expect(screen.getByLabelText('Public ID').props.value).toBe('HAWK2345');
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});
