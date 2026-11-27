import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from 'react-native';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FormSheet } from '@/components/ui/FormSheet';
import { Icon } from '@/components/ui/Icon';
import { isLandscape } from '@/features/map/layout';
import { useObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useTheme } from '@/theme/ThemeProvider';

import { getJoinCode, resetJoinCode } from './api';
import { formatMissionCode } from './codes';
import { MISSION_CODE_HEADING, MISSION_CODE_HINT, RESET_CODE_CONFIRM, RESET_CODE_HINT, sharingMessage, teamLoadFailed, TRY_AGAIN } from './messages';
import { observeMissionAccess, type MissionAccess } from './roles';
import { observeTeamMission, type TeamMission } from './team-data';
import { QrCode } from './ui/QrCode';

/**
 * The mission's QR code, a form sheet over Team (like New mission), for someone to scan in RTAP and ask to join. It
 * fetches the code on open; one that won't load says why, with Try again. The owner can reset it, after a confirm.
 * Landscape puts the words beside the code, so the sheet stays short.
 */
export function MissionCodeScreen({ missionId }: { missionId: string }) {
  const ctx = useCommandContext();
  const router = useRouter();
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);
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

  const size = landscape ? Math.min(height - 150, 220) : Math.min(width - 96, 264);
  const box = (
    <View
      style={{ width: size, height: size }}
      className={`items-center justify-center overflow-hidden rounded-lg ${code ? 'bg-qr-background' : 'border border-border bg-surface-input'}`}>
      {code ? (
        <QrCode testID="team-qr" value={formatMissionCode(code)} size={size - 16} label="Mission code" />
      ) : error ? (
        <View testID="team-code-failed" accessible accessibilityLabel="Mission code didn't load">
          <Icon name="qrcode-remove" size={48} color={colors['text-muted']} />
        </View>
      ) : (
        <ActivityIndicator testID="team-code-loading" color={colors['text-muted']} />
      )}
    </View>
  );
  const align = landscape ? '' : 'text-center';
  const words = (
    <View className={`gap-1 ${landscape ? '' : 'items-center'}`}>
      {mission?.name ? <Text className={`font-mono text-sm text-text-muted ${align}`}>{mission.name}</Text> : null}
      <Text className={`text-base font-semibold text-text ${align}`}>{MISSION_CODE_HEADING}</Text>
      {error ? (
        <View className={`gap-3 pt-1 ${landscape ? 'items-start' : 'items-center'}`}>
          <Text className={`text-sm text-danger ${align}`}>{error}</Text>
          <SmallButton label={TRY_AGAIN} icon="refresh" disabled={loading} onPress={tryAgain} />
        </View>
      ) : (
        <Text className={`text-sm text-text-muted ${align}`}>{MISSION_CODE_HINT}</Text>
      )}
    </View>
  );
  const resetRow = owner ? (
    <View className="flex-row items-center gap-3 border-t border-border-subtle pt-4">
      <Text className="flex-1 text-sm text-text-muted">{RESET_CODE_HINT}</Text>
      <SmallButton
        label="Reset code"
        icon="refresh"
        disabled={!code}
        onPress={() => {
          setResetError(null);
          setConfirming(true);
        }}
      />
    </View>
  ) : null;

  return (
    <FormSheet testID="mission-code-form" title="Mission code" onClose={() => router.back()} closeButton>
      {landscape ? (
        <View className="flex-row gap-5">
          {box}
          <View className="flex-1 justify-between gap-4">
            {words}
            {resetRow}
          </View>
        </View>
      ) : (
        <>
          <View className="items-center">{box}</View>
          {words}
          {resetRow}
        </>
      )}
      <ConfirmDialog
        visible={confirming}
        title="Reset code"
        message={RESET_CODE_CONFIRM}
        confirmLabel="Reset"
        error={resetError}
        onConfirm={() => void reset()}
        onCancel={() => setConfirming(false)}
      />
    </FormSheet>
  );
}

function SmallButton({ label, icon, disabled = false, onPress }: { label: string; icon: 'refresh'; disabled?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`flex-row items-center gap-2 rounded-xl border border-border bg-surface-raised px-4 py-3 active:opacity-60 ${disabled ? 'opacity-50' : ''}`}>
      <Icon name={icon} size={18} color={colors.text} />
      <Text className="font-semibold text-text">{label}</Text>
    </Pressable>
  );
}
