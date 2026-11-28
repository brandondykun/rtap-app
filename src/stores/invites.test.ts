import * as api from '@/features/sharing/api';

import { DEFAULT_ACCOUNT, useAccount } from './account';
import { useInvitesStore } from './invites';

jest.mock('@/features/sharing/api', () => ({
  ...jest.requireActual('@/features/sharing/api'),
  myInvites: jest.fn(async () => ({ ok: true, value: [{ id: 'i1', mission: { id: 'm1', name: 'Op Northfield', member_count: 3 }, invited_by_callsign: 'HAWK' }] })),
  myRequests: jest.fn(async () => ({ ok: true, value: [] })),
}));

beforeEach(() => {
  jest.clearAllMocks();
  useAccount.setState({ ...DEFAULT_ACCOUNT, user: { id: 'u1', public_id: 'VPR123' } as never });
  useInvitesStore.setState({ invites: [], requests: [] });
});

describe('useInvitesStore.refresh', () => {
  it('an answer the same as what is shown keeps the lists as they are, so nothing redraws', async () => {
    await useInvitesStore.getState().refresh();
    const { invites, requests } = useInvitesStore.getState();
    expect(invites).toHaveLength(1);
    await useInvitesStore.getState().refresh();
    expect(api.myInvites).toHaveBeenCalledTimes(2);
    expect(useInvitesStore.getState().invites).toBe(invites);
    expect(useInvitesStore.getState().requests).toBe(requests);
  });

  it('a changed answer replaces the list', async () => {
    await useInvitesStore.getState().refresh();
    jest.mocked(api.myInvites).mockResolvedValueOnce({ ok: true, value: [] } as never);
    await useInvitesStore.getState().refresh();
    expect(useInvitesStore.getState().invites).toEqual([]);
  });
});
