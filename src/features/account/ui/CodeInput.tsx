import { useRef, useState } from 'react';
import { Pressable, Text, View, type TextInput } from 'react-native';

import { TextField } from '@/components/ui/TextField';

type Props = {
  value: string;
  onChange: (code: string) => void;
  length?: number;
  /** Red under the boxes, which are outlined in red. */
  error?: string | null;
};

/** The digits are big; past this text size they would overflow their boxes. */
const DIGIT_MAX_SCALE = 1.4;

/**
 * The emailed code, one digit to a box. One field lies invisibly over the boxes and takes the typing, so the phone's
 * one-time-code autofill and a paste fill every box at once; anything but digits is dropped. While it is focused, the
 * next empty box rings in amber with a caret.
 */
export function CodeInput({ value, onChange, length = 6, error }: Props) {
  const [focused, setFocused] = useState(false);
  const input = useRef<TextInput>(null);
  const digits = value.slice(0, length);
  const active = focused ? Math.min(digits.length, length - 1) : -1;

  return (
    <View className="gap-2">
      {/* A tap anywhere on the boxes brings the keyboard back: the field over them is only as tall as a standard field,
          and the boxes grow taller with the text size. */}
      <Pressable testID="code-row" accessible={false} onPress={() => input.current?.focus()} className="active:opacity-60 flex-row gap-3">
        {Array.from({ length }, (_, i) => {
          const isActive = i === active && !error;
          const border = error ? 'border-danger' : isActive ? 'border-accent' : 'border-border';
          return (
            <View key={i} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className={`-m-[3px] flex-1 rounded-[15px] border-[3px] ${isActive ? 'border-accent-subtle' : 'border-transparent'}`}>
              <View testID={`code-box-${i}`} className={`min-h-14 items-center justify-center rounded-xl border bg-surface-input py-2 ${border}`}>
                {digits[i] ? (
                  <Text maxFontSizeMultiplier={DIGIT_MAX_SCALE} className="font-mono-bold text-3xl text-text">
                    {digits[i]}
                  </Text>
                ) : isActive && digits.length < length ? (
                  <View testID="code-caret" className="h-7 w-0.5 bg-accent" />
                ) : null}
              </View>
            </View>
          );
        })}
        {/* Nearly invisible, but still there to tap, long-press to paste, and for autofill to find. */}
        <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, justifyContent: 'center', opacity: 0.02 }}>
          <TextField
            ref={input}
            accessibilityLabel="Code"
            value={digits}
            onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, length))}
            keyboardType="number-pad"
            inputMode="numeric"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            caretHidden
            autoFocus
            // Typing always goes on the end, wherever the boxes were tapped.
            selection={{ start: digits.length, end: digits.length }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          />
        </View>
      </Pressable>
      {error ? <Text className="font-mono text-sm text-danger">{error}</Text> : null}
    </View>
  );
}
