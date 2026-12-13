import { Fragment, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

// The Account screen's card parts, shared with Plans.

/** A card's label: small tracked capitals, muted; a hint after it, on its line, in plain muted text (wrapping). */
export function Label({ children, hint }: { children: string; hint?: string }) {
  return (
    <Text className="font-mono-bold text-xs tracking-[2px] text-text-muted">
      {children.toUpperCase()}
      {hint ? <Text className="font-mono tracking-normal">{` · ${hint}`}</Text> : null}
    </Text>
  );
}

/**
 * The cards' small outlined button (Edit, Copy, Save, Cancel): an amber icon and its title in white. `accent` (Confirm)
 * has an amber outline and title, the one action the account still asks for.
 */
export function CardButton({
  title,
  accessibilityLabel,
  icon,
  onPress,
  tone = 'default',
  busy = false,
}: {
  title: string;
  accessibilityLabel?: string;
  icon: IconName;
  onPress: () => void;
  tone?: 'default' | 'accent';
  busy?: boolean;
}) {
  const { colors } = useTheme();
  const accent = tone === 'accent';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ busy, disabled: busy }}
      onPress={onPress}
      disabled={busy}
      hitSlop={8}
      className={`active:opacity-60 min-h-11 flex-row items-center gap-1.5 rounded-xl border px-3 ${accent ? 'border-accent' : 'border-border'}`}>
      {busy ? <ActivityIndicator size="small" color={colors.accent} /> : <Icon name={icon} size={18} color={colors.accent} />}
      <Text className={`font-mono-bold text-sm ${accent ? 'text-accent' : 'text-text'}`}>{title}</Text>
    </Pressable>
  );
}

/** One line of the details card: its label, the value (wrapping at large text), and an action or badge at the right. */
export function Detail({ label, children, action }: { label: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2 p-4">
      <View className="min-w-32 shrink grow gap-1">
        {label}
        {children}
      </View>
      {action}
    </View>
  );
}

/** A row of the actions card: an amber icon, the title in tracked capitals, and a chevron when it opens a screen. */
export function ActionRow({ title, icon, onPress, chevron = false, busy = false }: { title: string; icon: IconName; onPress: () => void; chevron?: boolean; busy?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ busy, disabled: busy }}
      onPress={onPress}
      disabled={busy}
      className="active:opacity-60 min-h-14 flex-row items-center gap-3 px-4 py-3">
      {busy ? <ActivityIndicator testID="auth-button-busy" color={colors.accent} /> : <Icon name={icon} size={22} color={colors.accent} />}
      <Text className="flex-1 font-mono-bold text-sm tracking-[2px] text-text">{title.toUpperCase()}</Text>
      {chevron ? <Icon name="chevron-right" size={22} color={colors['text-muted']} /> : null}
    </Pressable>
  );
}

/** A section: its title in small tracked capitals over its card. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3">
      <Text accessibilityRole="header" className="font-mono-bold text-sm uppercase tracking-[4px] text-text-muted">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** A card of rows with a line between each: the faint outline and lines of Team's cards. */
export function Card({ testID, children }: { testID: string; children: ReactNode[] }) {
  return (
    <View testID={testID} className="overflow-hidden rounded-2xl border border-border-subtle bg-surface">
      {children.map((row, i) => (
        <Fragment key={i}>
          {i > 0 ? <View className="h-px bg-border-subtle" /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}
