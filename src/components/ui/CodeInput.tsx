import { Fragment, useRef, useState } from 'react';
import { Pressable, Text, View, type TextInput } from 'react-native';

import { TextField } from '@/components/ui/TextField';

type Props = {
  value: string;
  onChange: (code: string) => void;
  length?: number;
  /** Red under the boxes, which are outlined in red. */
  error?: string | null;
  /**
   * `digits`: the emailed code (number pad, the phone's one-time-code autofill). `letters`: a mission code or public ID,
   * letters and digits in capitals (anything else dropped), from the alphabet those use.
   */
  kind?: 'digits' | 'letters';
  /** A dash drawn after this many boxes (K7MQ – 4XRT); it's never typed. */
  group?: number;
  /** What a screen reader calls the field. */
  label?: string;
  autoFocus?: boolean;
  /** The keyboard's return key (Send). */
  onSubmit?: () => void;
};

/** The digits are big; past this text size they would overflow their boxes. */
const DIGIT_MAX_SCALE = 1.4;

/** A letters code as typed or pasted, as the boxes hold it: capitals, no dash or spaces, at most `length`. */
export const lettersOnly = (text: string, length: number): string =>
  text
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, length);

/**
 * A code, one character to a box: the emailed code, a mission code or a public ID. One field lies invisibly over the
 * boxes and takes the typing, so autofill and a paste ("K7MQ-4XRT", "k7mq 4xrt") fill every box at once. While it is
 * focused, the next empty box rings in amber with a caret.
 */
export function CodeInput({ value, onChange, length = 6, error, kind = 'digits', group, label = 'Code', autoFocus = true, onSubmit }: Props) {
  const [focused, setFocused] = useState(false);
  const input = useRef<TextInput>(null);
  const chars = value.slice(0, length);
  const active = focused ? Math.min(chars.length, length - 1) : -1;
  const letters = kind === 'letters';
  // Eight boxes and a dash fit a phone's width at a smaller size than the emailed code's six.
  const many = length > 6;

  return (
    <View className="gap-2">
      {/* A tap anywhere on the boxes brings the keyboard back: the field over them is only as tall as a standard field,
          and the boxes grow taller with the text size. */}
      <Pressable testID="code-row" accessible={false} onPress={() => input.current?.focus()} className={`active:opacity-60 flex-row items-center ${many ? 'gap-1.5' : 'gap-3'}`}>
        {Array.from({ length }, (_, i) => {
          const isActive = i === active && !error;
          const border = error ? 'border-danger' : isActive ? 'border-accent' : 'border-border';
          return (
            <Fragment key={i}>
              {group && i === group ? (
                <View testID="code-dash" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="h-0.5 w-2.5 rounded-full bg-text-muted" />
              ) : null}
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="flex-1">
                <View testID={`code-box-${i}`} className={`items-center justify-center rounded-xl border bg-surface-input py-2 ${many ? 'min-h-12' : 'min-h-14'} ${border}`}>
                  {chars[i] ? (
                    <Text maxFontSizeMultiplier={DIGIT_MAX_SCALE} className={`font-mono-bold text-text ${many ? 'text-2xl' : 'text-3xl'}`}>
                      {chars[i]}
                    </Text>
                  ) : isActive && chars.length < length ? (
                    <View testID="code-caret" className={`w-0.5 bg-accent ${many ? 'h-6' : 'h-7'}`} />
                  ) : null}
                </View>
              </View>
            </Fragment>
          );
        })}
        {/* Nearly invisible, but still there to tap, long-press to paste, and for autofill to find. */}
        <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, justifyContent: 'center', opacity: 0.02 }}>
          <TextField
            ref={input}
            accessibilityLabel={label}
            value={chars}
            onChangeText={(text) => onChange(letters ? lettersOnly(text, length) : text.replace(/\D/g, '').slice(0, length))}
            {...(letters
              ? { autoCapitalize: 'characters' as const, autoCorrect: false, autoComplete: 'off' as const, spellCheck: false }
              : { keyboardType: 'number-pad' as const, inputMode: 'numeric' as const, textContentType: 'oneTimeCode' as const, autoComplete: 'one-time-code' as const })}
            returnKeyType={onSubmit ? 'send' : undefined}
            onSubmitEditing={onSubmit}
            caretHidden
            autoFocus={autoFocus}
            // Typing always goes on the end, wherever the boxes were tapped.
            selection={{ start: chars.length, end: chars.length }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          />
        </View>
      </Pressable>
      {error ? <Text className="font-mono text-sm text-danger">{error}</Text> : null}
    </View>
  );
}
