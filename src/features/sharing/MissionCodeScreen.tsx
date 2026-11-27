import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';

import { getJoinCode, resetJoinCode } from './api';
import { formatMissionCode } from './codes';
import { MISSION_CODE_HEADING, MISSION_CODE_HINT, RESET_CODE_CONFIRM, RESET_CODE_HINT, sharingMessage, teamLoadFailed } from './messages';
import { observeMissionAccess, type MissionAccess } from './roles';
import { observeTeamMission, type TeamMission } from './team-data';
import { QrSheet, SheetButton } from './ui/QrSheet';

/**
 * The mission's QR code, a form sheet over Team (like New mission), for someone to scan in RTAP and ask to join. It
 * fetches the code on open; one that won't load says why, with Try again. The owner can reset it, after a confirm.
 * Landscape puts the words beside the code, so the sheet stays short.
 */
export function MissionCodeScreen({ missionId }: { missionId: string }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const access = useObservable<MissionAccess | null>(() => observeMissionAccess(ctx.db, missionId, myPublicId), null, [ctx, missionId, myPublicId]);
  const mission = useObservable<TeamMission | null>(() => observeTeamMission(ctx.db, missionId), null, [ctx, missionId]);
  const owner = access?.role === 'owner';

  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const live = useRef(true);
  // State is set only once the answer is in (and the sheet is still open).
  const fetchCode = useCallback(
    () =>
      getJoinCode(missionId).then((r) => {
        if (!live.current) return;
        setLoading(false);
        if (r.ok) setCode(r.value);
        else setError(teamLoadFailed(true, false, r.error));
      }),
    [missionId],
  );
  useEffect(() => {
    live.current = true;
    void fetchCode();
    return () => {
      live.current = false;
    };
  }, [fetchCode]);
  const tryAgain = () => {
    setLoading(true);
    setError(null);
    void fetchCode();
  };

  const [confirming, setConfirming] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const reset = async () => {
    const r = await resetJoinCode(missionId);
    if (!r.ok) return setResetError(sharingMessage(r.error, 'resetCode'));
    setCode(r.value);
    setConfirming(false);
  };

  return (
    <>
      <QrSheet
        id="mission-code"
        title="Mission code"
        value={code ? formatMissionCode(code) : null}
        label="Mission code"
        failedLabel="Mission code didn't load"
        error={error}
        onTryAgain={tryAgain}
        busy={loading}
        owner={mission?.name}
        heading={MISSION_CODE_HEADING}
        hint={MISSION_CODE_HINT}
        footer={
          owner ? (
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
          ) : undefined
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
