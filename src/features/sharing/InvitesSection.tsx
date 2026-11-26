import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useToast } from '@/stores/toast';

import { acceptInvite, cancelRequest, declineInvite, sharingMessage, type Invite, type JoinRequest, type SharingResult } from './api';
import { useInvites } from './use-invites';

export const WAITING_FOR_APPROVAL = 'Waiting for approval';
export const REQUEST_DECLINED = 'Declined';

const members = (n: number) => `${n} ${n === 1 ? 'member' : 'members'}`;

/**
 * The top of Missions when anything waits: invitations (Accept / Decline) and the user's own join requests (Waiting for
 * approval with Cancel, Declined with Dismiss). Nothing while signed out or with nothing waiting. An accepted mission
 * arrives through sync.
 */
export function InvitesSection() {
  const { invites, requests, refresh } = useInvites();
  const [busy, setBusy] = useState<string | null>(null);
  // The guard read by every tap (state would be a stale closure in a second tap before the re-render).
  const working = useRef(false);

  if (invites.length === 0 && requests.length === 0) return null;

  // One answer at a time, until the lists are fetched again too; a refusal (no subscription, no callsign) is shown.
  const act = async (id: string, send: () => Promise<SharingResult<unknown>>) => {
    if (working.current) return;
    working.current = true;
    setBusy(id);
    try {
      const result = await send();
      if (!result.ok) useToast.getState().show(sharingMessage(result.error), 'error');
      await refresh();
    } finally {
      working.current = false;
      setBusy(null);
    }
  };

  return (
    <View testID="invites-section" className="gap-3 pb-2">
      {invites.length > 0 ? (
        <View className="gap-2">
          <Text className="font-mono-bold text-[11px] tracking-[3px] text-text-muted">INVITES</Text>
          {invites.map((i) => (
            <InviteCard key={i.id} invite={i} disabled={busy !== null} onAccept={() => void act(i.id, () => acceptInvite(i.id))} onDecline={() => void act(i.id, () => declineInvite(i.id))} />
          ))}
        </View>
      ) : null}
      {requests.length > 0 ? (
        <View className="gap-2">
          <Text className="font-mono-bold text-[11px] tracking-[3px] text-text-muted">MY REQUESTS</Text>
          {requests.map((r) => (
            <RequestCard key={r.id} request={r} disabled={busy !== null} onClear={() => void act(r.id, () => cancelRequest(r.id))} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function InviteCard({ invite, disabled, onAccept, onDecline }: { invite: Invite; disabled: boolean; onAccept: () => void; onDecline: () => void }) {
  const from = invite.invited_by_callsign || 'Someone';
  return (
    <View testID="invite-card" className="gap-3 rounded-2xl border border-border-subtle bg-surface p-4">
      <View className="gap-0.5">
        <Text className="text-lg font-bold text-text">{invite.mission.name}</Text>
        <Text className="text-sm text-text-muted">{`Invited by ${from} · ${members(invite.mission.member_count)}`}</Text>
      </View>
      <View className="flex-row gap-2">
        <CardButton label="Accept" primary disabled={disabled} onPress={onAccept} />
        <CardButton label="Decline" disabled={disabled} onPress={onDecline} />
      </View>
    </View>
  );
}

function RequestCard({ request, disabled, onClear }: { request: JoinRequest; disabled: boolean; onClear: () => void }) {
  const declined = request.state === 'declined';
  return (
    <View testID="request-card" className="flex-row items-center gap-3 rounded-2xl border border-border-subtle bg-surface p-4">
      <View className="flex-1 gap-0.5">
        <Text className="text-base font-bold text-text">{request.mission_name}</Text>
        <Text className="text-sm text-text-muted">{declined ? REQUEST_DECLINED : WAITING_FOR_APPROVAL}</Text>
      </View>
      <CardButton label={declined ? 'Dismiss' : 'Cancel'} disabled={disabled} onPress={onClear} />
    </View>
  );
}

function CardButton({ label, primary = false, disabled, onPress }: { label: string; primary?: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`h-10 items-center justify-center rounded-lg px-4 active:opacity-60 ${primary ? 'bg-accent' : 'border border-border bg-surface-raised'} ${disabled ? 'opacity-50' : ''}`}>
      <Text className={`text-base font-bold ${primary ? 'text-on-accent' : 'text-text'}`}>{label}</Text>
    </Pressable>
  );
}
