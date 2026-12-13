import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { getSymbolImage } from '@/features/symbology/render/get-symbol-image';

import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { renderWithProviders } from '@/test-utils/render';

import * as api from './api';
import { MissionIdentityScreen } from './MissionIdentityScreen';
import { CALLSIGN_RULE } from '@/lib/identity/callsign';
import { M, serverMember, sharedMission, BRAVO } from './team-fixtures';

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));
jest.mock('./api', () => ({
  ...jest.requireActual('./api'),
  setMissionIdentity: jest.fn(async () => ({ ok: true, value: {} })),
}));

async function open(mine: { mission_callsign?: string; mission_rank?: string; callsign_note?: string; mission_role?: string; mission_leader?: number } = {}) {
  const ctx = await sharedMission('member');
  await serverMember(ctx.db, BRAVO, 'K9-BRAVO', false, '2026-11-21T00:00:00Z', mine);
  useAccount.setState({ user: { ...useAccount.getState().user!, preferred_callsign: 'K9-BRAVO', rank: 'SGT' } });
  await renderWithProviders(<MissionIdentityScreen missionId={M} />, ctx);
  await screen.findByText(/Set a different callsign and rank for Op Northfield/);
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(mockDims, { width: 390, height: 844 });
  useAccount.setState(DEFAULT_ACCOUNT);
});

describe('MissionIdentityScreen', () => {
  it('is a page: nothing grabs the keyboard on open, and a tap off a field or a drag puts the keyboard away', async () => {
    await open();
    expect(screen.getByLabelText('Callsign').props.autoFocus).toBeFalsy();
    const scroll = screen.getByTestId('mission-identity-scroll');
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
    expect(scroll.props.keyboardDismissMode).toBeTruthy();
    expect(screen.getByLabelText('Close')).toBeTruthy();
  });

  it('lists every role inside the page scroll, so the whole list can be scrolled to', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText('Role: Unspecified'));
    const scroll = screen.getByTestId('mission-identity-scroll');
    expect(within(scroll).getByText('Antitank')).toBeTruthy();
    expect(within(scroll).getByText('Second in command')).toBeTruthy();
  });

  it('lists the roles alphabetically, Unspecified first', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText('Role: Unspecified'));
    const labels = within(screen.getByTestId('menu-select-options'))
      .getAllByRole('button')
      .map((b) => within(b).getAllByText(/./)[0].props.children as string);
    expect(labels[0]).toBe('Unspecified');
    expect(labels.slice(1)).toEqual([...labels.slice(1)].sort((a, b) => a.localeCompare(b)));
    expect(labels).toHaveLength(27);
  });

  it('lays each control out in its own padded section, as Settings does', async () => {
    await open();
    for (const label of ['Callsign', 'Rank']) expect(within(screen.getByTestId(`menu-section-${label}`)).getByLabelText(label)).toBeTruthy();
    expect(within(screen.getByTestId('menu-group-Role')).getByLabelText('Role: Unspecified')).toBeTruthy();
    expect(within(screen.getByTestId('menu-group-Role')).getByLabelText('Leader')).toBeTruthy();
  });

  it('Close goes back without saving', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText('Close'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(api.setMissionIdentity).not.toHaveBeenCalled();
  });

  describe('role and leader', () => {
    beforeEach(() => jest.mocked(getSymbolImage).mockImplementation(async (sidc) => ({ uri: `file:///s/${sidc}.png`, scale: 3 })));
    afterEach(() => jest.mocked(getSymbolImage).mockImplementation(async () => null));

    it('prefills the role and leader mark from the mission, and previews the symbol the team sees', async () => {
      await open({ mission_role: '110102', mission_leader: 1 });
      expect(screen.getByLabelText('Role: Medic')).toBeTruthy();
      expect(screen.getByLabelText('Leader').props.value).toBe(true);
      expect(screen.getByText('How your team sees you')).toBeTruthy();
      await waitFor(() => expect(within(screen.getByTestId('mission-identity-preview')).getByTestId('symbol-10032700711101020000')).toBeTruthy());
    });

    it('starts at Unspecified, no leader; picking a role and Leader updates the preview and saves just those', async () => {
      await open();
      await waitFor(() => expect(within(screen.getByTestId('mission-identity-preview')).getByTestId('symbol-10032700000000000000')).toBeTruthy());
      await fireEvent.press(screen.getByLabelText('Role: Unspecified'));
      await fireEvent.press(screen.getByText('Medic'));
      await fireEvent(screen.getByLabelText('Leader'), 'valueChange', true);
      await waitFor(() => expect(within(screen.getByTestId('mission-identity-preview')).getByTestId('symbol-10032700711101020000')).toBeTruthy());
      await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
      expect(api.setMissionIdentity).toHaveBeenCalledWith(M, { role: '110102', leader: true });
    });

    it('a callsign-only change leaves the role and leader out (they stay as they are)', async () => {
      await open({ mission_role: '110102', mission_leader: 1 });
      await fireEvent.changeText(screen.getByLabelText('Callsign'), 'GHOST');
      await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
      expect(api.setMissionIdentity).toHaveBeenCalledWith(M, { callsign: 'GHOST' });
    });

    it('going back to Unspecified sends an empty role', async () => {
      await open({ mission_role: '110102' });
      await fireEvent.press(screen.getByLabelText('Role: Medic'));
      await fireEvent.press(screen.getByText('Unspecified'));
      await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
      expect(api.setMissionIdentity).toHaveBeenCalledWith(M, { role: '' });
    });
  });

  it('is titled Callsign, rank and role with the note, and prefilled from the mission values', async () => {
    await open({ mission_callsign: 'RAVEN', mission_rank: 'CPT' });
    expect(screen.getByRole('header', { name: 'Callsign, rank and role' })).toBeTruthy();
    expect(screen.getByText("Set a different callsign and rank for Op Northfield. This will not affect your account callsign and rank. Leave empty to use K9-BRAVO · SGT.")).toBeTruthy();
    expect(screen.getByLabelText('Callsign').props.value).toBe('RAVEN');
    expect(screen.getByLabelText('Rank').props.value).toBe('CPT');
    expect(screen.getByLabelText('Callsign').props.placeholder).toBe('K9-BRAVO');
    expect(screen.getByLabelText('Rank').props.placeholder).toBe('SGT');
  });

  it('marks Rank optional while it is empty, and drops the mark once something is typed', async () => {
    await open({});
    const rank = screen.getByLabelText('Rank');
    expect(rank.props.accessibilityHint).toBe('Optional');
    expect(screen.getByTestId('rank-optional')).toHaveTextContent('Optional');
    await fireEvent.changeText(rank, 'SGT');
    expect(screen.queryByTestId('rank-optional')).toBeNull();
  });

  it('names only the account callsign when the account has no rank', async () => {
    await open({});
    await act(async () => useAccount.setState({ user: { ...useAccount.getState().user!, rank: '' } }));
    expect(screen.getByText('Set a different callsign and rank for Op Northfield. This will not affect your account callsign and rank. Leave empty to use K9-BRAVO.')).toBeTruthy();
  });

  it('opens empty when the mission has none of its own', async () => {
    await open();
    expect(screen.getByLabelText('Callsign').props.value).toBe('');
    expect(screen.getByLabelText('Rank').props.value).toBe('');
  });

  it('saves the normalized callsign and the rank, then goes back', async () => {
    await open();
    await fireEvent.changeText(screen.getByLabelText('Callsign'), '  raven   two ');
    await fireEvent.changeText(screen.getByLabelText('Rank'), ' CPT ');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(api.setMissionIdentity).toHaveBeenCalledWith(M, { callsign: 'RAVEN TWO', rank: 'CPT' });
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('empty fields save as empty (the account values show again)', async () => {
    await open({ mission_callsign: 'RAVEN', mission_rank: 'CPT' });
    await fireEvent.changeText(screen.getByLabelText('Callsign'), '');
    await fireEvent.changeText(screen.getByLabelText('Rank'), '');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(api.setMissionIdentity).toHaveBeenCalledWith(M, { callsign: '', rank: '' });
  });

  it('a taken callsign keeps the sheet open with the typed text', async () => {
    jest.mocked(api.setMissionIdentity).mockResolvedValueOnce({ ok: false, error: { code: 'callsign_taken', message: 'x' } } as never);
    await open();
    await fireEvent.changeText(screen.getByLabelText('Callsign'), 'raven');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The callsign RAVEN is already taken in this mission. Callsigns within a mission must be unique. Choose another.')).toBeTruthy();
    expect(screen.getByLabelText('Callsign').props.value).toBe('raven');
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  // Only the field at fault turns red: the rank was fine.
  it('a taken callsign marks only the callsign field', async () => {
    jest.mocked(api.setMissionIdentity).mockResolvedValueOnce({ ok: false, error: { code: 'callsign_taken', message: 'x' } } as never);
    await open();
    await fireEvent.changeText(screen.getByLabelText('Callsign'), 'raven');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('The callsign RAVEN is already taken in this mission. Callsigns within a mission must be unique. Choose another.');
    expect(screen.getByLabelText('Callsign').props.className).toContain('border-danger');
    expect(screen.getByLabelText('Rank').props.className).not.toContain('border-danger');
  });

  it('offline keeps it open with the sharing message', async () => {
    jest.mocked(api.setMissionIdentity).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: 'x' } } as never);
    await open();
    await fireEvent.changeText(screen.getByLabelText('Rank'), 'CPT');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    const { sharingMessage } = jest.requireActual('./messages');
    expect(await screen.findByText(sharingMessage({ code: 'offline', message: 'x' }, 'missionIdentity'))).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('a numbered member who changes only the rank sends no callsign (it stays automatic)', async () => {
    await open({ mission_callsign: 'K9-BRAVO 2', callsign_note: 'numbered' });
    expect(screen.getByLabelText('Callsign').props.value).toBe('K9-BRAVO 2');
    await fireEvent.changeText(screen.getByLabelText('Rank'), 'CPT');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(api.setMissionIdentity).toHaveBeenCalledWith(M, { rank: 'CPT' });
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('a changed callsign alone sends no rank', async () => {
    await open({ mission_callsign: 'RAVEN', mission_rank: 'CPT' });
    await fireEvent.changeText(screen.getByLabelText('Callsign'), 'ghost');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(api.setMissionIdentity).toHaveBeenCalledWith(M, { callsign: 'GHOST' });
  });

  it('an unchanged save sends nothing and goes back', async () => {
    await open({ mission_callsign: 'K9-BRAVO 2', mission_rank: 'CPT', callsign_note: 'numbered' });
    await fireEvent.changeText(screen.getByLabelText('Callsign'), ' k9-bravo  2 ');
    await fireEvent.changeText(screen.getByLabelText('Rank'), ' CPT ');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(api.setMissionIdentity).not.toHaveBeenCalled();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('a cleared callsign refused as taken names the account callsign', async () => {
    jest.mocked(api.setMissionIdentity).mockResolvedValueOnce({ ok: false, error: { code: 'callsign_taken', message: 'x' } } as never);
    await open({ mission_callsign: 'RAVEN' });
    await fireEvent.changeText(screen.getByLabelText('Callsign'), '');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(api.setMissionIdentity).toHaveBeenCalledWith(M, { callsign: '' });
    expect(await screen.findByText('The callsign K9-BRAVO is already taken in this mission. Callsigns within a mission must be unique. Choose another.')).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('Save is disabled until your own member row has loaded', async () => {
    const ctx = await sharedMission('member');
    useAccount.setState({ user: { ...useAccount.getState().user!, public_id: 'NOT-LOADED', preferred_callsign: 'K9-BRAVO', rank: 'SGT' } });
    await renderWithProviders(<MissionIdentityScreen missionId={M} />, ctx);
    await screen.findByText(/Set a different callsign and rank for Op Northfield/);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByLabelText('Rank'), 'CPT');
    await fireEvent.press(button);
    await fireEvent(screen.getByLabelText('Rank'), 'submitEditing');
    expect(api.setMissionIdentity).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('an invalid callsign shows the rule and sends nothing', async () => {
    await open();
    await fireEvent.changeText(screen.getByLabelText('Callsign'), '!!');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(CALLSIGN_RULE)).toBeTruthy();
    expect(api.setMissionIdentity).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Callsign').props.className).toContain('border-danger');
    expect(screen.getByLabelText('Rank').props.className).not.toContain('border-danger');
  });
});
