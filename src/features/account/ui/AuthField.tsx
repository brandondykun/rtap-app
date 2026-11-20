import { useState, type ReactNode, type Ref } from 'react';
import { Pressable, Text, View, type TextInput, type TextInputProps } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { TextField } from '@/components/ui/TextField';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * For a screen with two password fields (Create account, Change password). iOS treats such a form as a sign-up or
 * password change and, with the app not yet linked to its website for passwords, reloads the keyboard while one is
 * typed in. Calling the fields one-time-code fields keeps iOS's password AutoFill off them, so iOS won't offer to save
 * these passwords. Android ignores this and still sees `autoComplete`. Drop it once the app has associated domains.
 */
export const NO_IOS_PASSWORD_AUTOFILL = { textContentType: 'oneTimeCode' } as const;

type Props = Omit<TextInputProps, 'style' | 'value' | 'onChangeText' | 'secureTextEntry'> & {
  /** Named above the field in tracked capitals; also the field's accessibility label. */
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  /** Red under the field, which is outlined in red. */
  error?: string | null;
  /** A password: hidden, with an eye at the right that shows it. */
  secure?: boolean;
  /** Inside the field at the right, before the eye (the strength meter in landscape, the match tick). */
  trailing?: ReactNode;
  /** A link at the right of the label (Forgot?). */
  labelAction?: { title: string; onPress: () => void };
  ref?: Ref<TextInput>;
};

/**
 * A field on the account screens: an uppercase tracked label (a link such as Forgot? at its right), the app's TextField
 * in its large size (amber border while focused, like every other field), an eye that shows a password, and its error
 * in red underneath.
 */
export function AuthField({ label, value, onChangeText, error, secure = false, trailing, labelAction, ...rest }: Props) {
  const { colors } = useTheme();
  const [shown, setShown] = useState(false);
  const eye = secure ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={shown ? 'Hide password' : 'Show password'}
      onPress={() => setShown((s) => !s)}
      hitSlop={10}
      className="active:opacity-60">
      <Icon name={shown ? 'eye-off-outline' : 'eye-outline'} size={22} color={colors['text-muted']} />
    </Pressable>
  ) : null;
  const inside =
    trailing != null || eye ? (
      <>
        {trailing}
        {eye}
      </>
    ) : undefined;

  return (
    <View className="gap-2">
      <View className="flex-row items-end justify-between gap-3">
        <Text className="shrink font-mono-bold text-xs tracking-[2px] text-text-muted">{label.toUpperCase()}</Text>
        {labelAction ? (
          <Pressable accessibilityRole="button" accessibilityLabel={labelAction.title} onPress={labelAction.onPress} hitSlop={8} className="active:opacity-60">
            <Text className="font-mono text-sm text-accent">{labelAction.title}</Text>
          </Pressable>
        ) : null}
      </View>
      <TextField
        large
        mono
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        invalid={!!error}
        secureTextEntry={secure && !shown}
        trailing={inside}
        {...rest}
      />
      {error ? <Text className="font-mono text-sm text-danger">{error}</Text> : null}
    </View>
  );
}
