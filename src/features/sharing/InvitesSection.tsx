import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { nameAndRank } from '@/features/account/name-and-rank';
import { useToast } from '@/stores/toast';

import { acceptInvite, cancelRequest, declineInvite, type JoinRequest, type ReceivedInvite, type SharingResult } from './api';
import { CANCEL_REQUEST_TITLE, cancelRequestConfirm, inviteAccepted, REQUEST_DECLINED, sharingMessage, WAITING_FOR_APPROVAL, type SharingAction } from './messages';
import { useInvites } from './use-invites';

const members = (n: number) => `${n} ${n === 1 ? 'member' : 'members'}`;

/**
 * The top of Missions when anything waits: invitations (Accept / Decline) and the user's own join requests (Waiting for
 * approval with Cancel, which asks first; Declined with Dismiss). Nothing while signed out or with nothing waiting. An accepted mission
 * arrives through sync.
 */
export function InvitesSection() {
  const { invites, requests, refresh } = useInvites();
  const [busy, setBusy] = useState<string | null>(null);
  // The guard read by every tap (state would be a stale closure in a second tap before the re-render).
  const working = useRef(false);
  // The waiting request Cancel was tapped on, until the confirm is answered.
  const [cancelling, setCancelling] = useState<JoinRequest | null>(null);

  if (invites.length === 0 && requests.length === 0) return null;

  // One answer at a time, until the lists are fetched again too; a refusal (no subscription, no callsign) says what to do.
  const act = async (id: string, action: SharingAction, send: () => Promise<SharingResult<unknown>>, done?: string) => {
    if (working.current) return;
    working.current = true;
    setBusy(id);
    try {
      const result = await send();
      if (!result.ok) useToast.getState().show(sharingMessage(result.error, action), 'error');
      else if (done) useToast.getState().show(done, 'info');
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
            <InviteCard
              key={i.id}
              invite={i}
              disabled={busy !== null}
              onAccept={() => void act(i.id, 'acceptInvite', () => acceptInvite(i.id), inviteAccepted(i.mission.name))}
              onDecline={() => void act(i.id, 'declineInvite', () => declineInvite(i.id))}
            />
          ))}
        </View>
      ) : null}
      {requests.length > 0 ? (
        <View className="gap-2">
          <Text className="font-mono-bold text-[11px] tracking-[3px] text-text-muted">MY REQUESTS</Text>
          {requests.map((r) => (
            <RequestCard
              key={r.id}
              request={r}
              disabled={busy !== null}
              // Dismissing a declined one only tidies the list; cancelling a waiting one asks first.
              onClear={() => (r.state === 'declined' ? void act(r.id, 'cancelRequest', () => cancelRequest(r.id)) : setCancelling(r))}
            />
          ))}
        </View>
      ) : null}
      <ConfirmDialog
        visible={cancelling !== null}
        title={CANCEL_REQUEST_TITLE}
        message={cancelling ? cancelRequestConfirm(cancelling.mission_name) : ''}
        confirmLabel="Cancel request"
        cancelLabel="Keep waiting"
        onConfirm={() => {
          const r = cancelling;
          setCancelling(null);
          if (r) void act(r.id, 'cancelRequest', () => cancelRequest(r.id));
        }}
        onCancel={() => setCancelling(null)}
      />
    </View>
  );
}

function InviteCard({ invite, disabled, onAccept, onDecline }: { invite: ReceivedInvite; disabled: boolean; onAccept: () => void; onDecline: () => void }) {
  const from = invite.invited_by_callsign || 'Someone';
  const line = nameAndRank({ first_name: invite.invited_by_first_name, last_name: invite.invited_by_last_name, rank: invite.invited_by_rank });
  return (
    <View testID="invite-card" className="gap-3 rounded-2xl border border-border-subtle bg-surface p-4">
      <View className="gap-0.5">
        <Text className="text-lg font-bold text-text">{invite.mission.name}</Text>
        <Text className="text-sm text-text-muted">{`Invited by ${from}${line ? ` · ${line}` : ''} · ${members(invite.mission.member_count)}`}</Text>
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
