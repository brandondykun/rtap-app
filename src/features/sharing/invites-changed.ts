/**
 * Missions whose pending invites changed on a screen over Team (an invite sent from the scanner or Invite by ID). Back on
 * top, Team asks for its invites again only when its mission is here, so closing those screens without sending fetches
 * nothing (and shows no "Updating pending invites…").
 */
const changed = new Set<string>();

export function noteInvitesChanged(missionId: string): void {
  changed.add(missionId);
}

/** Whether `missionId`'s invites changed since Team last looked; looking clears it. */
export function takeInvitesChanged(missionId: string): boolean {
  return changed.delete(missionId);
}
