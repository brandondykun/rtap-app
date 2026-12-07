import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { nameAndRank } from '@/features/account/name-and-rank';
import { useToast } from '@/stores/toast';

import { acceptInvite, declineInvite, type ReceivedInvite, type SharingResult } from './api';
import { inviteAccepted, sharingMessage, type SharingAction } from './messages';
import { useInvites } from './use-invites';

const members = (n: number) => `${n} ${n === 1 ? 'member' : 'members'}`;

/**
 * The top of Missions when an invitation waits for an answer (Accept / Decline). Nothing while signed out or with none.
 * An accepted mission arrives through sync. The user's own join requests are in the Joined group (`MyRequests`).
 */
export function InvitesSection() {
  const { invites, refresh } = useInvites();
  const [busy, setBusy] = useState<string | null>(null);
  // The guard read by every tap (state would be a stale closure in a second tap before the re-render).
  const working = useRef(false);

  if (invites.length === 0) return null;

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
