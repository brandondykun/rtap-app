import { NO_CONNECTION } from '@/lib/api/errors';

import {
  acceptInvite,
  ackDeparture,
  approveRequest,
  cancelInvite,
  cancelRequest,
  declineInvite,
  declineRequest,
  devSweep,
  inviteUser,
  keepOnDevice,
  leaveMission,
  reachServer,
  listJoinRequests,
  listMissionInvites,
  myDepartures,
  myInvites,
  myRequests,
  removeMember,
  requestToJoin,
  resetJoinCode,
  setMembersCanInvite,
  setMissionIdentity,
  type SharingResult,
} from './api';

const M = '01111111-1111-4111-8111-111111111111';
const ID = '0aaaaaaa-1111-4111-8111-111111111111';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let calls: { method: string; path: string; body: unknown }[];
let reply: () => Response | Promise<Response>;

beforeEach(() => {
  calls = [];
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const req = input as Request;
    const text = await req.text();
    calls.push({ method: req.method, path: new URL(req.url).pathname, body: text ? JSON.parse(text) : undefined });
    return reply();
  }) as unknown as typeof fetch;
});

describe('sharing API calls', () => {
  it.each<[string, () => Promise<SharingResult<unknown>>, string, string, unknown]>([
    ['inviteUser', () => inviteUser(M, 'ABCD-EF23'), 'POST', `/api/v1/missions/${M}/invites/`, { public_id: 'ABCD-EF23' }],
    ['listMissionInvites', () => listMissionInvites(M), 'GET', `/api/v1/missions/${M}/invites/`, undefined],
    ['cancelInvite', () => cancelInvite(M, ID), 'DELETE', `/api/v1/missions/${M}/invites/${ID}/`, undefined],
    ['myInvites', () => myInvites(), 'GET', '/api/v1/invites/', undefined],
    ['acceptInvite', () => acceptInvite(ID), 'POST', `/api/v1/invites/${ID}/accept/`, undefined],
    ['declineInvite', () => declineInvite(ID), 'POST', `/api/v1/invites/${ID}/decline/`, undefined],
    ['requestToJoin', () => requestToJoin('code-1'), 'POST', '/api/v1/join-requests/', { code: 'code-1' }],
    ['myRequests', () => myRequests(), 'GET', '/api/v1/join-requests/', undefined],
    ['cancelRequest', () => cancelRequest(ID), 'DELETE', `/api/v1/join-requests/${ID}/`, undefined],
    ['listJoinRequests', () => listJoinRequests(M), 'GET', `/api/v1/missions/${M}/join-requests/`, undefined],
    ['approveRequest', () => approveRequest(M, ID), 'POST', `/api/v1/missions/${M}/join-requests/${ID}/approve/`, undefined],
    ['declineRequest', () => declineRequest(M, ID), 'POST', `/api/v1/missions/${M}/join-requests/${ID}/decline/`, undefined],
    ['resetJoinCode', () => resetJoinCode(M), 'POST', `/api/v1/missions/${M}/join-code/reset/`, undefined],
    ['setMembersCanInvite', () => setMembersCanInvite(M, false), 'PATCH', `/api/v1/missions/${M}/settings/`, { members_can_invite: false }],
    ['setMissionIdentity', () => setMissionIdentity(M, { callsign: 'GHOST', rank: '' }), 'PATCH', `/api/v1/missions/${M}/me/`, { callsign: 'GHOST', rank: '' }],
    ['leaveMission', () => leaveMission(M, ID, false), 'POST', `/api/v1/missions/${M}/leave/`, { token: ID, keep_copy: false }],
    ['reachServer', () => reachServer(), 'GET', '/api/v1/me/', undefined],
    ['removeMember', () => removeMember(M, 'ABCD-EF23', true), 'POST', `/api/v1/missions/${M}/members/ABCD-EF23/remove/`, { force: true }],
    ['myDepartures', () => myDepartures(), 'GET', '/api/v1/departures/', undefined],
    ['ackDeparture', () => ackDeparture(M), 'POST', `/api/v1/departures/${M}/ack/`, undefined],
    ['keepOnDevice', () => keepOnDevice(M), 'POST', `/api/v1/missions/${M}/keep-on-device/`, undefined],
    ['devSweep', () => devSweep(), 'POST', '/api/v1/missions/dev/sweep/', undefined],
  ])('%s sends its request', async (_name, call, method, path, body) => {
    reply = () => json(200, { code: 'c', mission_id: M });
    const result = await call();
    expect(calls).toEqual([{ method, path, body }]);
    expect(result.ok).toBe(true);
  });

  it('a 204 is a success with nothing in it', async () => {
    reply = () => new Response(null, { status: 204 });
    expect(await ackDeparture(M)).toEqual({ ok: true, value: undefined });
  });

  it('returns what the server sent', async () => {
    reply = () => json(200, { code: 'new-code' });
    expect(await resetJoinCode(M)).toEqual({ ok: true, value: 'new-code' });
    reply = () => json(200, { mission_id: M });
    expect(await acceptInvite(ID)).toEqual({ ok: true, value: { mission_id: M } });
  });

  it('a refusal is its code and message', async () => {
    reply = () => json(404, { code: 'join_code_invalid', detail: 'That code is not valid.' });
    expect(await requestToJoin('old')).toEqual({ ok: false, error: { code: 'join_code_invalid', message: 'That code is not valid.' } });
  });

  it('no connection is an error too', async () => {
    globalThis.fetch = jest.fn(() => Promise.reject(new TypeError('Network request failed'))) as unknown as typeof fetch;
    expect(await myInvites()).toEqual({ ok: false, error: { code: 'offline', message: NO_CONNECTION } });
  });
});

describe('rate limits', () => {
  it('carry how long to wait', async () => {
    reply = () => new Response(JSON.stringify({ code: 'throttled', detail: 'Slow down.' }), { status: 429, headers: { 'Retry-After': '30' } });
    expect(await myInvites()).toEqual({ ok: false, error: { code: 'rate_limited', message: 'Too many tries. Wait 30 s.', waitSeconds: 30 } });
  });
});
