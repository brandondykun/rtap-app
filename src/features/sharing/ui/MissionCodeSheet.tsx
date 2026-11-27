import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Icon } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { formatMissionCode } from '../codes';
import { MISSION_CODE_HEADING, MISSION_CODE_HINT, RESET_CODE_CONFIRM, RESET_CODE_HINT, TRY_AGAIN } from '../messages';
import { QrCode } from './QrCode';
import { SheetTitle, TeamSheet } from './TeamSheet';

type Props = {
  visible: boolean;
  missionName: string;
  /** null while it loads, or when it couldn't load (`error` says why). */
  code: string | null;
  error: string | null;
  busy: boolean;
  onTryAgain: () => void;
  /** Only the owner resets the code. */
  owner: boolean;
  /** Resets the code; the failure message, or null once the new code is in. */
  onReset: () => Promise<string | null>;
  onClose: () => void;
};

/**
 * The mission's QR code, big enough to scan from across a table: a sheet from the bottom in portrait, a card in the
 * middle in landscape (see TeamSheet). The owner can reset the code from here, after a confirm.
 */
export function MissionCodeSheet(props: Props) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  return (
    <TeamSheet id="mission-code" visible={props.visible} onClose={props.onClose}>
      {(close, landscape) =>
        landscape ? (
          <View className="flex-row gap-5">
            <CodeBox code={props.code} error={props.error} size={Math.min(height - insets.top - insets.bottom - 100, 306)} />
            <View className="flex-1 justify-between gap-4">
              <View className="gap-5">
                <SheetTitle label={props.missionName} title="Mission code" onClose={close} />
                <Prompt {...props} />
              </View>
              {props.owner ? (
                <View className="items-start gap-3 border-t border-border-subtle pt-4">
                  <Text className="text-base leading-6 text-text-muted">{RESET_CODE_HINT}</Text>
                  <ResetButton {...props} />
                </View>
              ) : null}
            </View>
          </View>
        ) : (
          <View className="gap-5">
            <SheetTitle label={props.missionName} title="Mission code" onClose={close} />
            <View className="items-center">
              <CodeBox code={props.code} error={props.error} size={Math.min(width - 112, 264, height - 440)} />
            </View>
            <Prompt {...props} center />
            {props.owner ? (
              <View className="flex-row items-center gap-4 border-t border-border-subtle pt-4">
                <Text className="flex-1 text-base leading-6 text-text-muted">{RESET_CODE_HINT}</Text>
                <ResetButton {...props} />
              </View>
            ) : null}
          </View>
        )
      }
    </TeamSheet>
  );
}

/** The code on a white tile; a spinner while it loads, a crossed-out code when it couldn't. */
function CodeBox({ code, error, size }: { code: string | null; error: string | null; size: number }) {
  const { colors } = useTheme();
  let inner: ReactNode;
  if (code) inner = <QrCode testID="team-qr" value={formatMissionCode(code)} size={size - 24} label="Mission code" />;
  else if (error)
    inner = (
      <View testID="team-code-failed" accessible accessibilityLabel="Mission code didn't load">
        <Icon name="qrcode-remove" size={56} color={colors['text-muted']} />
      </View>
    );
  else inner = <ActivityIndicator testID="team-code-loading" color={colors['text-muted']} />;
  return (
    <View style={{ width: size, height: size }} className={`items-center justify-center rounded-[20px] ${code ? 'bg-qr-background' : 'border border-border bg-surface-sunken'}`}>
      {inner}
    </View>
  );
}

/** What to do with the code; when it couldn't load, why and Try again instead of the brightness hint. */
function Prompt({ error, busy, onTryAgain, code, center = false }: Props & { center?: boolean }) {
  const align = center ? 'text-center' : '';
  return (
    <View className={`gap-1 ${center ? 'items-center' : ''}`}>
      <Text className={`text-xl font-bold text-text ${align}`}>{MISSION_CODE_HEADING}</Text>
      {error && !code ? (
        <View className={`gap-3 pt-1 ${center ? 'items-center' : 'items-start'}`}>
          <Text className={`text-base text-danger ${align}`}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={TRY_AGAIN}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={onTryAgain}
            className="h-11 items-center justify-center rounded-xl border border-border bg-surface-raised px-4 active:opacity-60">
            <Text className="text-base font-semibold text-text">{TRY_AGAIN}</Text>
          </Pressable>
        </View>
      ) : (
        <Text className={`text-base leading-6 text-text-muted ${align}`}>{MISSION_CODE_HINT}</Text>
      )}
    </View>
  );
}

/** Reset code, after the confirm; a refused reset says why in the confirm, which stays open. */
function ResetButton({ code, onReset }: Props) {
  const { colors } = useTheme();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    const failed = await onReset();
    if (failed) return setError(failed);
    setConfirming(false);
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Reset code"
        accessibilityState={{ disabled: !code }}
        disabled={!code}
        onPress={() => {
          setError(null);
          setConfirming(true);
        }}
        className={`h-12 flex-row items-center gap-2 rounded-xl border border-border bg-surface-raised px-4 active:opacity-60 ${code ? '' : 'opacity-50'}`}>
        <Icon name="refresh" size={22} color={colors.text} />
        <Text className="text-base font-bold text-text">Reset code</Text>
      </Pressable>
      <ConfirmDialog
        visible={confirming}
        title="Reset code"
        message={RESET_CODE_CONFIRM}
        confirmLabel="Reset"
        error={error}
        onConfirm={() => void run()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
