import { type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';
import { Icon, type IconName } from '@/components/ui/Icon';
import { isLandscape } from '@/features/map/layout';
import { useTheme } from '@/theme/ThemeProvider';

import { TRY_AGAIN } from '../messages';
import { QrCode } from './QrCode';

type Props = {
  /** Names its test IDs: `<id>-form`, `<id>-tile`, `<id>-qr`, `<id>-loading`, `<id>-failed`. */
  id: string;
  /** The sheet's title (Mission code, My code). */
  title: string;
  /** What the code holds; null while it loads, or when it couldn't load (`error`). */
  value: string | null;
  /** What a screen reader says for the code, and for the crossed-out code when it didn't load. */
  label: string;
  failedLabel: string;
  error?: string | null;
  /** Try again after `error`; busy while it asks. */
  onTryAgain?: () => void;
  busy?: boolean;
  /** A small mono line naming whose code it is (the mission's name, your public ID). */
  owner?: string;
  /** The owner line is an ID to read out or type (your public ID): large, bold and letterspaced rather than muted. */
  ownerIsId?: boolean;
  /** The code to read out or type (a mission's join code, K7MQ-4XRT): large, bold and letterspaced, above the owner line. */
  code?: string;
  /** Under the code: a mark about it (the mission code's New code, after a reset). */
  codeNote?: ReactNode;
  /** What to do with it, and how it works. */
  heading: string;
  hint: string;
  /** Under a line at the bottom (the mission code's Reset). */
  footer?: ReactNode;
  onClose: () => void;
};

/**
 * Every QR code the app shows to be scanned (a mission's code on Team, your own on Account) opens the same way: a form
 * sheet with the code on its white tile, whose code it is, what scanning it does, and a ✕ (see FormSheet). Portrait
 * stacks them; landscape puts the words beside the code so the sheet stays short.
 */
export function QrSheet({ id, title, value, label, failedLabel, error = null, onTryAgain, busy = false, owner, ownerIsId = false, code, codeNote, heading, hint, footer, onClose }: Props) {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);
  const size = landscape ? Math.min(height - 150, 220) : Math.min(width - 96, 264);
  const box = (
    // No overflow-hidden here or on the code: Android never paints a view added inside one that clips to rounded corners
    // once it's on screen, and the mission code arrives after the sheet opens (it showed as a blank white tile).
    <View
      testID={`${id}-tile`}
      style={{ width: size, height: size }}
      className={`items-center justify-center rounded-lg ${value ? 'bg-qr-background' : 'border border-border bg-surface-input'}`}>
      {value ? (
        <QrCode testID={`${id}-qr`} value={value} size={size - 16} label={label} />
      ) : error ? (
        <View testID={`${id}-failed`} accessible accessibilityLabel={failedLabel}>
          <Icon name="qrcode-remove" size={48} color={colors['text-muted']} />
        </View>
      ) : (
        <ActivityIndicator testID={`${id}-loading`} color={colors['text-muted']} />
      )}
    </View>
  );
  const align = landscape ? '' : 'text-center';
  const words = (
    <View className={`gap-1 ${landscape ? '' : 'items-center'}`}>
      {code ? (
        <Text testID={`${id}-code`} selectable className={`pb-1 font-mono-bold text-2xl tracking-[4px] text-text ${align}`}>
          {code}
        </Text>
      ) : null}
      {codeNote}
      {owner ? (
        <Text
          testID={`${id}-owner`}
          selectable={ownerIsId}
          className={`${ownerIsId ? 'pb-2 font-mono-bold text-2xl tracking-[4px] text-text' : 'font-mono text-sm text-text-muted'} ${align}`}>
          {owner}
        </Text>
      ) : null}
      <Text className={`text-base font-semibold text-text ${align}`}>{heading}</Text>
      {error ? (
        <View className={`gap-3 pt-1 ${landscape ? 'items-start' : 'items-center'}`}>
          <Text className={`text-sm text-danger ${align}`}>{error}</Text>
          {onTryAgain ? <SheetButton label={TRY_AGAIN} icon="refresh" disabled={busy} onPress={onTryAgain} /> : null}
        </View>
      ) : (
        <Text className={`text-sm text-text-muted ${align}`}>{hint}</Text>
      )}
    </View>
  );
  const bottom = footer ? <View className="border-t border-border-subtle pt-4">{footer}</View> : null;
  return (
    <FormSheet testID={`${id}-form`} title={title} onClose={onClose} closeButton>
      {landscape ? (
        <View className="flex-row gap-5">
          {box}
          <View className="flex-1 justify-between gap-4">
            {words}
            {bottom}
          </View>
        </View>
      ) : (
        <>
          <View className="items-center">{box}</View>
          {words}
          {bottom}
        </>
      )}
    </FormSheet>
  );
}

/** A bordered button in a QR sheet (Try again, Reset code). */
export function SheetButton({ label, icon, disabled = false, onPress }: { label: string; icon: IconName; disabled?: boolean; onPress: () => void }) {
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
