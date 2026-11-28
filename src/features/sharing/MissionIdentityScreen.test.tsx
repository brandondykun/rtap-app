import { fireEvent, screen } from '@testing-library/react-native';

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

async function open(mine: { mission_callsign?: string; mission_rank?: string } = {}) {
  const ctx = await sharedMission('member');
  await serverMember(ctx.db, BRAVO, 'K9-BRAVO', false, '2026-11-21T00:00:00Z', mine);
  useAccount.setState({ user: { ...useAccount.getState().user!, preferred_callsign: 'K9-BRAVO', rank: 'SGT' } });
  await renderWithProviders(<MissionIdentityScreen missionId={M} />, ctx);
  await screen.findByText(/Only in Op Northfield/);
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(mockDims, { width: 390, height: 844 });
  useAccount.setState(DEFAULT_ACCOUNT);
});

describe('MissionIdentityScreen', () => {
  it('is titled Callsign and rank with the note, and prefilled from the mission values', async () => {
    await open({ mission_callsign: 'RAVEN', mission_rank: 'CPT' });
    expect(screen.getByRole('header', { name: 'Callsign and rank' })).toBeTruthy();
    expect(screen.getByText("Only in Op Northfield. Leave a field empty to use your account's: K9-BRAVO · SGT.")).toBeTruthy();
    expect(screen.getByLabelText('Callsign').props.value).toBe('RAVEN');
    expect(screen.getByLabelText('Rank').props.value).toBe('CPT');
    expect(screen.getByLabelText('Callsign').props.placeholder).toBe('K9-BRAVO');
    expect(screen.getByLabelText('Rank').props.placeholder).toBe('SGT');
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
    expect(await screen.findByText('Another member of this mission already goes by RAVEN. Choose another.')).toBeTruthy();
    expect(screen.getByLabelText('Callsign').props.value).toBe('raven');
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('offline keeps it open with the sharing message', async () => {
    jest.mocked(api.setMissionIdentity).mockResolvedValueOnce({ ok: false, error: { code: 'offline', message: 'x' } } as never);
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    const { sharingMessage } = jest.requireActual('./messages');
    expect(await screen.findByText(sharingMessage({ code: 'offline', message: 'x' }, 'missionIdentity'))).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('an invalid callsign shows the rule and sends nothing', async () => {
    await open();
    await fireEvent.changeText(screen.getByLabelText('Callsign'), '!!');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(CALLSIGN_RULE)).toBeTruthy();
    expect(api.setMissionIdentity).not.toHaveBeenCalled();
  });
});
