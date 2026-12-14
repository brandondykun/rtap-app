import { api } from '@/lib/api/client';
import { failureMessage } from '@/lib/api/errors';
import type { components } from '@/lib/api/schema';

import { request } from '@/features/account/request';

import type { SharingError } from './messages';

export type Invite = components['schemas']['Invite'];
/** An invite as its invitee gets it: the only place the inviter's name and rank travel. */
export type ReceivedInvite = components['schemas']['ReceivedInvite'];
export type JoinRequest = components['schemas']['JoinRequest'];
export type MissionJoinRequest = components['schemas']['MissionJoinRequest'];
export type Departure = components['schemas']['Departure'];
export type InviteAccepted = components['schemas']['InviteAccepted'];
export type MissionIdentity = components['schemas']['MissionIdentity'];
export type MissionSettings = components['schemas']['MissionSettings'];
/** Whether a mission is running, or why not, with its players and seats. */
export type MissionSharing = components['schemas']['MissionSharing'];

export type { SharingError } from './messages';
export { CALLSIGN_REQUIRED, sharingMessage } from './messages';

export type SharingResult<T> = { ok: true; value: T } | { ok: false; error: SharingError };

type Answer<T> = { data?: T; error?: unknown; response: Response };

/** Sends one request; its answer as a result. A 204 is a success with nothing in it. */
async function call<T>(send: () => Promise<Answer<T>>): Promise<SharingResult<T>> {
  const result = await request(send);
  if ('data' in result) return { ok: true, value: result.data };
  const { failure } = result;
  const error: SharingError = { code: failure.kind === 'api' ? failure.code : failure.kind, message: failureMessage(failure) };
  if (failure.kind === 'rate_limited') error.waitSeconds = failure.waitSeconds;
  if (failure.kind === 'api' && failure.data && typeof failure.data === 'object') error.data = failure.data as Record<string, unknown>;
  return { ok: false, error };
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

/** For each mission the user can approve on, how many join requests wait (missions with none aren't listed). */
export const waitingRequests = () => call(() => api.GET('/api/v1/join-requests/waiting/'));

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

/** A new join code; the old one stops working. Owner only. */
export const resetJoinCode = (missionId: string): Promise<SharingResult<string>> =>
  mapped(
    call(() => api.POST('/api/v1/missions/{mission_id}/join-code/reset/', missionPath(missionId))),
    (v) => v.code,
  );

export const setMembersCanInvite = (missionId: string, on: boolean) =>
  call(() => api.PATCH('/api/v1/missions/{mission_id}/settings/', { ...missionPath(missionId), body: { members_can_invite: on } }));

/** What to change: a field left out stays as it is. */
export type SetMissionIdentityBody = components['schemas']['PatchedMissionIdentityUpdateRequest'];

/** The signed-in member's callsign and rank in this mission only; '' clears a field (the account's shows again). */
export const setMissionIdentity = (missionId: string, body: SetMissionIdentityBody): Promise<SharingResult<MissionIdentity>> =>
  call(() => api.PATCH('/api/v1/missions/{mission_id}/me/', { ...missionPath(missionId), body }));

// Leaving and removing

/**
 * Leaves the mission; membership ends at once. `token` is this departure's new UUID (this device's copy is recorded by it,
 * so make the copy with it first when keeping one) and `keepCopy` the user's choice, which the account's other phones follow.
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

// Starting and ending a mission (its host only)

export const missionSharing = (missionId: string) => call(() => api.GET('/api/v1/missions/{mission_id}/sharing/', missionPath(missionId)));

/** `opPass`: one of the host's unused Op Passes to start with; without one the server uses the subscription, or the smallest pass that fits. */
export const startMissionOnServer = (missionId: string, opPass: string | null = null) =>
  call(() => api.POST('/api/v1/missions/{mission_id}/start/', { ...missionPath(missionId), body: opPass ? { op_pass: opPass } : {} }));

/** Uses an unused Op Pass on the running mission, for more seats; its 72 hours start now. */
export const addOpPassOnServer = (missionId: string, opPass: string) =>
  call(() => api.POST('/api/v1/missions/{mission_id}/op-pass/', { ...missionPath(missionId), body: { op_pass: opPass } }));

/** Owner only: turns every member's location sharing off (each can turn it back on). */
export const stopLocationsOnServer = (missionId: string) => call(() => api.POST('/api/v1/missions/{mission_id}/stop-locations/', missionPath(missionId)));

export const endMissionOnServer = (missionId: string) => call(() => api.POST('/api/v1/missions/{mission_id}/end/', missionPath(missionId)));

/**
 * Owner only: takes a sync-only mission off the server now (its devices each copy it, as a `kept_on_device` departure).
 * Refused `mission_shared` once it has been shared (delete it instead).
 */
export const keepOnDevice = (missionId: string): Promise<SharingResult<null>> =>
  mapped(call(() => api.POST('/api/v1/missions/{mission_id}/keep-on-device/', missionPath(missionId))), () => null);

/** Development only (404 unless the server has test grants on): takes the account's uncovered missions off the server now. */
export const devSweep = (): Promise<SharingResult<null>> => mapped(call(() => api.POST('/api/v1/missions/dev/sweep/')), () => null);
