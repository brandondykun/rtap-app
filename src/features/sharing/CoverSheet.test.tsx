import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { components } from '@/lib/api/schema';
import { makeTestContext } from '@/lib/db/test-database';
import { useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';
import { renderWithProviders } from '@/test-utils/render';

import * as api from './api';
import { CoverSheet } from './CoverSheet';
import { useSharingAnswers } from './sharing-answers';
import { startMission } from './start-mission';
import { M, OWNER, user } from './team-fixtures';

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

type OpPass = components['schemas']['OpPass'];
type Sharing = api.MissionSharing;
const SHARING: Sharing = { state: 'running', running: true, started_at: null, ended_at: null, runs_until: null, location_stopped_at: null, players: 2, seats: 30, op_pass_expires_at: null, op_pass_plan: 'platoon', op_pass_ends_sharing: false };
jest.mock('./start-mission', () => ({ startMission: jest.fn() }));
jest.mock('./api', () => ({ ...jest.requireActual('./api'), addOpPassOnServer: jest.fn() }));

const opPass = (id: string, plan: 'squad' | 'platoon' | 'company', seats: number): OpPass => ({
  id,
  plan,
  source: 'test_store',
  created_at: '2026-11-30T00:00:00Z',
  seats,
  mission: null,
  expires_at: null,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(startMission).mockResolvedValue({ ok: true, value: SHARING });
  jest.mocked(api.addOpPassOnServer).mockResolvedValue({ ok: true, value: SHARING });
  useToast.setState({ toast: null });
  useAccount.setState({
    user: {
      ...user(OWNER),
      subscription: { plan: 'squad', source: 'test_store', expires_at: '2099-01-01T00:00:00Z', seats: 9, period: 'monthly' },
      op_passes: [opPass('s1', 'squad', 9), opPass('p1', 'platoon', 30), opPass('p2', 'platoon', 30), opPass('c1', 'company', 120)],
    },
  });
});

describe('Start with…', () => {
  it('lists the subscription and each tier of pass, the subscription picked first, and starts with it', async () => {
    const ctx = makeTestContext();
    await renderWithProviders(<CoverSheet missionId={M} mode="start" players={2} seats={9} />, ctx);
    expect(screen.getByText('Start with')).toBeTruthy();
    expect(screen.getByLabelText('Squad Monthly, Up to 9 members · your subscription').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByLabelText('Platoon Op Pass, Up to 30 members · 72 hours · 2 unused')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Start sharing' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(startMission).toHaveBeenCalledWith(ctx, M, undefined, null);
    expect(useSharingAnswers.getState().answer).toMatchObject({ missionId: M, status: SHARING });
  });

  it('with no plan and two unused passes of one tier, lists that tier once, "2 unused"', async () => {
    useAccount.setState({ user: { ...user(OWNER), subscription: null, op_passes: [opPass('s1', 'squad', 9), opPass('s2', 'squad', 9)] } });
    await renderWithProviders(<CoverSheet missionId={M} mode="start" players={2} seats={9} />);
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.props.accessibilityLabel)).toEqual(['Squad Op Pass, Up to 9 members · 72 hours · 2 unused']);
    expect(screen.queryByLabelText(/your subscription/)).toBeNull();
  });

  it('starts with the pass picked', async () => {
    const ctx = makeTestContext();
    await renderWithProviders(<CoverSheet missionId={M} mode="start" players={2} seats={9} />, ctx);
    await fireEvent.press(screen.getByLabelText('Platoon Op Pass, Up to 30 members · 72 hours · 2 unused'));
    await fireEvent.press(screen.getByRole('button', { name: 'Start sharing' }));
    await waitFor(() => expect(startMission).toHaveBeenCalledWith(ctx, M, undefined, 'p1'));
  });

  it('lists only what fits the players', async () => {
    await renderWithProviders(<CoverSheet missionId={M} mode="start" players={12} seats={9} />);
    expect(screen.queryByLabelText(/^Squad/)).toBeNull();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
  });

  it('a refusal shows on the sheet, saying what to do, and it stays open', async () => {
    jest.mocked(startMission).mockResolvedValue({ ok: false, error: { code: 'op_pass_unavailable', message: '' } });
    await renderWithProviders(<CoverSheet missionId={M} mode="start" players={2} seats={9} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Start sharing' }));
    expect(await screen.findByText("That Op Pass has already been used, so it can't be used here. Pick another, then tap Start sharing again.")).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});

describe('Use an Op Pass', () => {
  it('offers passes bigger than the seats now, smallest first, and uses the one picked', async () => {
    await renderWithProviders(<CoverSheet missionId={M} mode="add" players={9} seats={9} />);
    expect(screen.getByText('Use an Op Pass')).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.props.accessibilityLabel)).toEqual(['Platoon Op Pass, Up to 30 members · 72 hours · 2 unused', 'Company Op Pass, Up to 120 members · 72 hours']);
    await fireEvent.press(screen.getByRole('button', { name: 'Use pass' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(api.addOpPassOnServer).toHaveBeenCalledWith(M, 'p1');
    expect(useToast.getState().toast?.message).toBe('Platoon Op Pass in use: room for 30 members for the next 72 hours.');
  });
});
