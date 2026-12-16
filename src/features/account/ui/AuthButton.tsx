import { ActivityIndicator, Pressable, Text, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

type Props = {
  /** Written in capitals on the button; read as given. */
  title: string;
  onPress: () => void;
  variant: 'primary' | 'secondary' | 'danger';
  /** Dimmed and not pressable (VERIFY until the code is whole). */
  disabled?: boolean;
  /** Waiting on the server: a spinner in place of the arrow, and not pressable meanwhile. */
  busy?: boolean;
  /**
   * Primary: replaces the arrow at the right. Secondary: an amber icon before the title (RESEND CODE's refresh). Danger:
   * an icon before the title (DELETE ACCOUNT's bin).
   */
  icon?: IconName;
  /** Read in place of the title, when the title leans on what is around it ("Subscribe" under the tier picked). */
  accessibilityLabel?: string;
  /** Its share of a row it shares with another button (Terms and Privacy in landscape: Sign out beside Agree). */
  style?: StyleProp<ViewStyle>;
};

/**
 * The account screens' buttons. Primary is the welcome screen's Get started: full-width amber, its title at the left
 * in tracked capitals and an arrow at the right. Secondary is outlined, its title centred. Danger is the primary's size
 * in red, its icon and title centred (DELETE ACCOUNT). All grow with the text size.
 */
export function AuthButton({ title, onPress, variant, disabled = false, busy = false, icon, accessibilityLabel, style }: Props) {
  const { colors } = useTheme();
  const inactive = disabled || busy;
  const label = title.toUpperCase();
  const a11y = { accessibilityRole: 'button' as const, accessibilityLabel: accessibilityLabel ?? title, accessibilityState: { disabled: inactive, busy } };

  if (variant === 'primary') {
    return (
      <Pressable
        {...a11y}
        onPress={onPress}
        disabled={inactive}
        style={style}
        className={`active:opacity-60 min-h-14 flex-row items-center justify-between gap-3 rounded-2xl bg-accent px-6 py-3 ${disabled ? 'opacity-40' : ''}`}>
        <Text className="flex-1 font-mono-bold text-base tracking-[3px] text-on-accent">{label}</Text>
        {busy ? (
          <ActivityIndicator testID="auth-button-busy" color={colors['on-accent']} />
        ) : (
          <Icon name={icon ?? 'arrow-right'} size={24} color={colors['on-accent']} />
        )}
      </Pressable>
    );
  }
  if (variant === 'danger') {
    return (
      <Pressable
        {...a11y}
        onPress={onPress}
        disabled={inactive}
        style={style}
        className={`active:opacity-60 min-h-14 flex-row items-center justify-center gap-3 rounded-2xl bg-danger-strong px-6 py-3 ${disabled ? 'opacity-40' : ''}`}>
        {busy ? (
          <ActivityIndicator testID="auth-button-busy" color={colors.text} />
        ) : icon ? (
          <Icon name={icon} size={22} color={colors.text} />
        ) : null}
        <Text className="shrink text-center font-mono-bold text-base tracking-[3px] text-text">{label}</Text>
      </Pressable>
    );
  }
  return (
    <Pressable
      {...a11y}
      onPress={onPress}
      disabled={inactive}
      style={style}
      className={`active:opacity-60 min-h-12 flex-row items-center justify-center gap-3 rounded-2xl border border-border px-5 py-2.5 ${disabled ? 'opacity-40' : ''}`}>
      {busy ? (
        <ActivityIndicator testID="auth-button-busy" color={colors.accent} />
      ) : icon ? (
        <Icon name={icon} size={20} color={colors.accent} />
      ) : null}
      <Text className="shrink text-center font-mono-bold text-sm tracking-[2px] text-text">{label}</Text>
    </Pressable>
  );
}
