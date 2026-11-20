import { useState, type ReactNode, type Ref } from 'react';
import { Pressable, Text, View, type TextInput, type TextInputProps } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { TextField } from '@/components/ui/TextField';
import { useTheme } from '@/theme/ThemeProvider';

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
 * A field on the account screens: an uppercase tracked label (a link such as Forgot? at its right), a large rounded
 * field that rings in amber while focused, an eye that shows a password, and its error in red underneath.
 */
export function AuthField({ label, value, onChangeText, error, secure = false, trailing, labelAction, onFocus, onBlur, ...rest }: Props) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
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
      {/* The focus ring: a soft amber halo just outside the field's own amber border. */}
      <View testID="auth-field-ring" className={`-m-[3px] rounded-[15px] border-[3px] ${focused && !error ? 'border-accent-subtle' : 'border-transparent'}`}>
        <TextField
          large
          mono
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          invalid={!!error}
          secureTextEntry={secure && !shown}
          trailing={inside}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          {...rest}
        />
      </View>
      {error ? <Text className="font-mono text-sm text-danger">{error}</Text> : null}
    </View>
  );
}
