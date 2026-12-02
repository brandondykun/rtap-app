import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Share, Text, View } from 'react-native';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useRememberedObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useToast } from '@/stores/toast';

import { resetJoinCode } from './api';
import { displayJoinCode, formatMissionCode } from './codes';
import {
  MISSION_CODE_ASKS_APPROVER,
  MISSION_CODE_COPIED,
  MISSION_CODE_HEADING,
  MISSION_CODE_HINT,
  MISSION_CODE_NOT_SYNCED,
  missionCodeAsks,
  missionCodeShareText,
  RESET_CODE_CONFIRM,
  RESET_CODE_HINT,
  sharingMessage,
} from './messages';
import { observeMissionAccess, type MissionAccess } from './roles';
import { observeTeamMission, type TeamMission } from './team-data';
import { QrSheet, SheetButton } from './ui/QrSheet';

/**
 * The mission's QR code, a form sheet over Team (like New mission), for someone to scan in RTAP and ask to join. The
 * code comes with the mission's sync, so it shows at once and offline, and a reset made anywhere replaces it. Until it
 * has reached this phone the sheet says so; it shows on its own once it arrives. The owner can reset it, after a
 * confirm; a member is told instead that scanning only asks to join, and who approves. Landscape puts the words beside the code, so the sheet stays short.
 */
export function MissionCodeScreen({ missionId }: { missionId: string }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  // Remembered as the map and Team read them, so it usually opens complete; until both are read it shows only its loading
  // state, never the code without who you are (an owner's Reset, or a member's note arriving after).
  const access = useRememberedObservable<MissionAccess | null>(
    ctx.db,
    `mission-access:${missionId}:${myPublicId ?? ''}`,
    () => observeMissionAccess(ctx.db, missionId, myPublicId),
    null,
    [ctx, missionId, myPublicId],
  );
  // undefined: not read from the phone yet.
  const mission = useRememberedObservable<TeamMission | null | undefined>(ctx.db, `mission-code:${missionId}`, () => observeTeamMission(ctx.db, missionId), undefined, [ctx, missionId]);
  const known = access !== null && mission !== undefined;
  const owner = access?.role === 'owner';
  // A member is told that scanning only asks to join, and who answers: the owner, or (while members can add people) them.
  const ownerCallsign = access?.members.find((m) => m.isOwner)?.callsign;
  const asks = access && !owner ? (access.canInvite ? MISSION_CODE_ASKS_APPROVER : ownerCallsign ? missionCodeAsks(ownerCallsign) : null) : null;
  const synced = mission?.joinCode ?? null;

  // The owner's reset shows its new code at once, until sync brings any code other than the one it replaced (the same
  // new one, shortly, or a later reset made elsewhere).
  const [resetTo, setResetTo] = useState<{ code: string; over: string | null } | null>(null);
  const code = resetTo && resetTo.over === synced ? resetTo.code : synced;

  const [confirming, setConfirming] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const reset = async () => {
    const r = await resetJoinCode(missionId);
    if (!r.ok) return setResetError(sharingMessage(r.error, 'resetCode'));
    setResetTo({ code: r.value, over: synced });
    setConfirming(false);
  };

  return (
    <>
      <QrSheet
        id="mission-code"
        title="Mission code"
        value={known && code ? formatMissionCode(code) : null}
        code={known && code ? displayJoinCode(code) : undefined}
        label="Mission code"
        failedLabel="Mission code not on this device yet"
        error={known && !code ? MISSION_CODE_NOT_SYNCED : null}
        owner={known ? mission?.name : undefined}
        heading={MISSION_CODE_HEADING}
        hint={MISSION_CODE_HINT}
        footer={
          !known ? undefined : (
            <View className="gap-4">
              {code ? (
                // To send in a message: typed under Join a mission → Enter code, it asks to join as scanning does.
                <View testID="mission-code-send" className="flex-row gap-3">
                  <SheetButton
                    label="Copy"
                    icon="content-copy"
                    onPress={() =>
                      void Clipboard.setStringAsync(displayJoinCode(code)).then(() => useToast.getState().show(MISSION_CODE_COPIED, 'info'))
                    }
                  />
                  <SheetButton label="Share" icon="share-variant-outline" onPress={() => void Share.share({ message: missionCodeShareText(mission?.name ?? '', displayJoinCode(code)) })} />
                </View>
              ) : null}
              {owner ? (
                <View className="flex-row items-center gap-3">
                  <Text className="flex-1 text-sm text-text-muted">{RESET_CODE_HINT}</Text>
                  <SheetButton
                    label="Reset code"
                    icon="refresh"
                    disabled={!code}
                    onPress={() => {
                      setResetError(null);
                      setConfirming(true);
                    }}
                  />
                </View>
              ) : asks ? (
                <Text testID="mission-code-asks" className="text-sm text-text-muted">
                  {asks}
                </Text>
              ) : null}
            </View>
          )
        }
        onClose={() => router.back()}
      />
      <ConfirmDialog
        visible={confirming}
        title="Reset code"
        message={RESET_CODE_CONFIRM}
        confirmLabel="Reset"
        error={resetError}
        onConfirm={() => void reset()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
