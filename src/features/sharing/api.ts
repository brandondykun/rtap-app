import { api } from '@/lib/api/client';
import { failureMessage } from '@/lib/api/errors';
import type { components } from '@/lib/api/schema';

import { request } from '@/features/account/request';

export type Invite = components['schemas']['Invite'];
export type JoinRequest = components['schemas']['JoinRequest'];
export type MissionJoinRequest = components['schemas']['MissionJoinRequest'];
export type Departure = components['schemas']['Departure'];
export type InviteAccepted = components['schemas']['InviteAccepted'];
export type MissionSettings = components['schemas']['MissionSettings'];

/** What went wrong: the server's code (or `offline`, `unavailable`, `rate_limited`) and the line to show for it. */
export type SharingError = { code: string; message: string };

export type SharingResult<T> = { ok: true; value: T } | { ok: false; error: SharingError };

/** The copy for `callsign_required`: sharing names everyone by callsign. */
export const CALLSIGN_REQUIRED = 'Set a callsign so your team can see who you are';

type Answer<T> = { data?: T; error?: unknown; response: Response };

/** Sends one request; its answer as a result. A 204 is a success with nothing in it. */
async function call<T>(send: () => Promise<Answer<T>>): Promise<SharingResult<T>> {
  const result = await request(send);
  if ('data' in result) return { ok: true, value: result.data };
  const { failure } = result;
  return { ok: false, error: { code: failure.kind === 'api' ? failure.code : failure.kind, message: failureMessage(failure) } };
}

/** A result with its value reshaped. */
async function mapped<T, U>(result: Promise<SharingResult<T>>, fn: (value: T) => U): Promise<SharingResult<U>> {
  const r = await result;
  return r.ok ? { ok: true, value: fn(r.value) } : r;
}

const missionPath = (missionId: string) => ({ params: { path: { mission_id: missionId } } });

// Invites

export const inviteUser = (missionId: string, publicId: string) =>
  call(() => api.POST('/api/v1/missions/{mission_id}/invites/', { ...missionPath(missionId), body: { public_id: publicId } }));

export const listMissionInvites = (missionId: string) => call(() => api.GET('/api/v1/missions/{mission_id}/invites/', missionPath(missionId)));

export const cancelInvite = (missionId: string, inviteId: string): Promise<SharingResult<void>> =>
  call(() => api.DELETE('/api/v1/missions/{mission_id}/invites/{invite_id}/', { params: { path: { mission_id: missionId, invite_id: inviteId } } }));

/** Invites waiting for the signed-in user. Works without a subscription. */
export const myInvites = () => call(() => api.GET('/api/v1/invites/'));

export const acceptInvite = (inviteId: string) =>
  call(() => api.POST('/api/v1/invites/{invite_id}/accept/', { params: { path: { invite_id: inviteId } } }));

export const declineInvite = (inviteId: string): Promise<SharingResult<void>> =>
  call(() => api.POST('/api/v1/invites/{invite_id}/decline/', { params: { path: { invite_id: inviteId } } }));

// Join requests

/** Asks to join the mission of a scanned join code. */
export const requestToJoin = (code: string) => call(() => api.POST('/api/v1/join-requests/', { body: { code } }));

export const myRequests = () => call(() => api.GET('/api/v1/join-requests/'));

/** Withdraws a waiting request, or dismisses a declined one. */
export const cancelRequest = (requestId: string): Promise<SharingResult<void>> =>
  call(() => api.DELETE('/api/v1/join-requests/{request_id}/', { params: { path: { request_id: requestId } } }));

export const listJoinRequests = (missionId: string) => call(() => api.GET('/api/v1/missions/{mission_id}/join-requests/', missionPath(missionId)));

export const approveRequest = (missionId: string, requestId: string) =>
  call(() =>
    api.POST('/api/v1/missions/{mission_id}/join-requests/{request_id}/approve/', { params: { path: { mission_id: missionId, request_id: requestId } } }),
  );

export const declineRequest = (missionId: string, requestId: string): Promise<SharingResult<void>> =>
  call(() =>
    api.POST('/api/v1/missions/{mission_id}/join-requests/{request_id}/decline/', { params: { path: { mission_id: missionId, request_id: requestId } } }),
  );

// The mission's code and settings

/** The mission's join code (what its QR carries). */
export const getJoinCode = (missionId: string): Promise<SharingResult<string>> =>
  mapped(
    call(() => api.GET('/api/v1/missions/{mission_id}/join-code/', missionPath(missionId))),
    (v) => v.code,
  );

/** A new join code; the old one stops working. Owner only. */
export const resetJoinCode = (missionId: string): Promise<SharingResult<string>> =>
  mapped(
    call(() => api.POST('/api/v1/missions/{mission_id}/join-code/reset/', missionPath(missionId))),
    (v) => v.code,
  );

export const setMembersCanInvite = (missionId: string, on: boolean) =>
  call(() => api.PATCH('/api/v1/missions/{mission_id}/settings/', { ...missionPath(missionId), body: { members_can_invite: on } }));

// Leaving and removing

/**
 * Leaves the mission; membership ends at once. `token` is this departure's new UUID (the copy's ids derive from it, so
 * make the copy with it first when keeping one) and `keepCopy` the user's choice, which the account's other phones follow.
 */
export const leaveMission = (missionId: string, token: string, keepCopy: boolean): Promise<SharingResult<void>> =>
  call(() => api.POST('/api/v1/missions/{mission_id}/leave/', { ...missionPath(missionId), body: { token, keep_copy: keepCopy } }));

/** Whether the server answers this signed-in account (online, and the session still accepted). Nothing else is asked. */
export const reachServer = (): Promise<SharingResult<void>> => mapped(call(() => api.GET('/api/v1/me/')), () => undefined);

/** Owner only. `force` deletes the mission from their phone instead of leaving them a copy. */
export const removeMember = (missionId: string, publicId: string, force: boolean): Promise<SharingResult<void>> =>
  call(() =>
    api.POST('/api/v1/missions/{mission_id}/members/{public_id}/remove/', {
      params: { path: { mission_id: missionId, public_id: publicId } },
      body: { force },
    }),
  );

/** Missions this account lost access to: `pending` ones still to copy and acknowledge, recent ended ones as a record. */
export const myDepartures = () => call(() => api.GET('/api/v1/departures/'));

/** Tells the server the mission is copied on this phone; sync then removes it. Safe to repeat. */
export const ackDeparture = (missionId: string): Promise<SharingResult<void>> =>
  call(() => api.POST('/api/v1/departures/{mission_id}/ack/', { params: { path: { mission_id: missionId } } }));

/** The line to show for a sharing failure: the app's copy where it has one, else the server's (or the connection's). */
export function sharingMessage(err: SharingError): string {
  switch (err.code) {
    case 'callsign_required':
      return CALLSIGN_REQUIRED;
    default:
      return err.message;
  }
}
