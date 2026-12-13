import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import * as members from '@/features/sharing/roles';
import { CommandContextProvider } from '@/lib/db/command-context-provider';
import { makeTestContext } from '@/lib/db/test-database';
import { useAccount } from '@/stores/account';

import { useTeammateSidcs } from './use-teammate-sidcs';

const member = (publicId: string, missionRole = '', missionLeader = false): members.Member => ({
  publicId, callsign: publicId, firstName: '', lastName: '', rank: '', missionCallsign: '', missionRank: '', missionRole, missionLeader, callsignNote: '', isOwner: false, joinedAt: '2026-01-01',
});

afterEach(() => jest.restoreAllMocks());

describe('useTeammateSidcs', () => {
  it("lists the other members' distinct symbols, leaving out your own", async () => {
    useAccount.setState({ user: { public_id: 'me' } as never });
    jest.spyOn(members, 'observeMissionAccess').mockImplementation(() => {
      const { of } = jest.requireActual('rxjs');
      return of({ role: 'member', canInvite: false, joinedAt: null, members: [member('me', '110220', true), member('a', '110102'), member('b', '110102'), member('c')] });
    });
    const ctx = makeTestContext();
    const wrapper = ({ children }: { children: ReactNode }) => <CommandContextProvider value={ctx}>{children}</CommandContextProvider>;
    const { result } = await renderHook(() => useTeammateSidcs('m1'), { wrapper });
    await waitFor(() => expect(result.current).toEqual(['10032700001101020000', '10032700000000000000']));
  });
});
