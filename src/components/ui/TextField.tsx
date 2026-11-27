import { useRef, useState, type ReactNode, type Ref } from 'react';
import { Platform, Pressable, TextInput, useWindowDimensions, View, type TextInputProps } from 'react-native';

import { useSettings } from '@/stores/settings';
import { useTheme } from '@/theme/ThemeProvider';

import { Icon, type IconName } from './Icon';

/** Keeps the keyboard's suggestion strip away (see the Keyboard suggestions setting). */
const NO_SUGGESTIONS = { autoCorrect: false, spellCheck: false, textContentType: 'none' } as const;

/** Keyboards (and input modes) that are an iPhone number pad: no return key. */
const NUMBER_PAD_KEYBOARDS = new Set<TextInputProps['keyboardType']>(['number-pad', 'decimal-pad', 'numeric', 'phone-pad']);
const NUMBER_PAD_MODES = new Set<TextInputProps['inputMode']>(['numeric', 'decimal', 'tel']);

/**
 * On an iPhone number pad, a return key type (or accessory button label) makes React Native add its own toolbar with a
 * Done button over the keyboard, which stacks under the KeyboardBar's Done. The pad has no return key to show anyway, so
 * the field drops both there; Android's number pad has a return key and keeps them.
 */
export function withoutNumberPadReturnKey<T extends Pick<TextInputProps, 'keyboardType' | 'inputMode' | 'returnKeyType' | 'enterKeyHint' | 'inputAccessoryViewButtonLabel'>>(props: T): T {
  if (Platform.OS !== 'ios') return props;
  if (!NUMBER_PAD_KEYBOARDS.has(props.keyboardType) && !NUMBER_PAD_MODES.has(props.inputMode)) return props;
  const { returnKeyType: _r, enterKeyHint: _e, inputAccessoryViewButtonLabel: _l, ...rest } = props;
  return rest as T;
}

type Props = Omit<TextInputProps, 'style'> & {
  invalid?: boolean;
  mono?: boolean;
  /** Tighter side padding for short fixed-width fields (MGRS parts). */
  dense?: boolean;
  /** 8 pt corners instead of 12, to nest concentrically inside a card with 8 pt padding. */
  nested?: boolean;
  /** An × on the right that empties the field (shown while it has text and is editable). Single-line only. */
  clearable?: boolean;
  /** A muted icon inside the field on the left (a search field's magnifier). Single-line only. */
  icon?: IconName;
  /** Shown inside the field at its right (an eye, a match tick); the text stops short of it. Single-line only. */
  trailing?: ReactNode;
  /** The account screens' field: 52 pt tall (taller with larger text), 16 pt text and sides. Single-line only. */
  large?: boolean;
  /** A short code typed big (Invite by ID): 64 pt tall, 26 pt letterspaced mono, a soft ring round it. Single-line only. */
  code?: boolean;
  ref?: Ref<TextInput>;
};

/** A large field's least height, and the room around its text as the text grows. */
const LARGE_HEIGHT = 52;
const LARGE_FONT = 16;

/**
 * The app's one text input (menus, forms, screens): dark field, amber border while focused, red
 * when invalid, and single-line text vertically centred. Lint rejects a raw <TextInput> elsewhere.
 */
export function TextField({ invalid = false, mono = false, dense = false, nested = false, clearable = false, icon, trailing, large = false, code = false, ref, onFocus, onBlur, multiline, ...rest }: Props) {
  const { colors } = useTheme();
  const suggestions = useSettings((s) => s.keyboardSuggestions);
  const { fontScale } = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  // How wide `trailing` is, so the text stops short of it.
  const [trailingWidth, setTrailingWidth] = useState(0);
  const showTrailing = trailing != null && !multiline;
  const isLarge = large && !multiline;
  const inner = useRef<TextInput>(null);
  const border = invalid ? 'border-danger' : focused ? 'border-accent' : 'border-border';
  const showIcon = icon !== undefined && !multiline;
  const showClear = clearable && !multiline && rest.editable !== false && (rest.value ?? '') !== '';
  // The field keeps its own handle (the clear button refocuses it) and still hands the node to `ref`.
  const setRef = (node: TextInput | null) => {
    inner.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };
  const clear = () => {
    rest.onChangeText?.('');
    inner.current?.focus();
  };
  const input = (
    <TextInput
      ref={setRef}
      placeholderTextColor={colors['text-muted']}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
      multiline={multiline}
      // Android landscape would otherwise swap the screen for a full-screen editor (hiding the map and menus).
      disableFullscreenUI
      // No suggestion strip over the keyboard (iOS's predictive / AutoFill bar) unless Settings asks for it: it takes room
      // the menu and map need. All three are needed, or iOS keeps the strip. A field's own choice (names: never) wins.
      {...(suggestions ? null : NO_SUGGESTIONS)}
      // A fixed height and no line-height keep single-line text vertically centred on iOS
      // (Tailwind's text-lg adds a 28 pt line-height that pushes TextInput text down). Multiline text and its
      // placeholder start at the top: Android would otherwise centre them vertically.
      // A large field grows with the text size, so large text is never clipped.
      style={{
        textAlignVertical: multiline ? 'top' : 'center',
        ...(isLarge ? { height: Math.max(LARGE_HEIGHT, Math.round(LARGE_FONT * fontScale * 1.4) + 20) } : null),
        ...(showTrailing ? { paddingRight: trailingWidth + 8 } : null),
      }}
      className={
        code
          ? `h-16 rounded-xl border-2 bg-surface-input px-5 py-0 font-mono-bold text-[26px] tracking-[4px] text-text ${border}`
          : `${nested ? 'rounded-lg' : 'rounded-xl'} border bg-surface-input ${isLarge ? 'px-4' : dense ? 'px-2' : 'px-3'} ${showIcon ? 'pl-11' : ''} ${clearable ? 'pr-11' : ''} ${isLarge ? 'text-base' : 'text-[18px]'} text-text ${multiline ? 'min-h-24 py-3' : isLarge ? 'py-0' : 'h-12 py-0'} ${mono ? 'font-mono' : ''} ${border}`
      }
      {...withoutNumberPadReturnKey(rest)}
    />
  );
  // The ring: a wash of the border's color just outside it (amber focused, red when wrong).
  if (code) return <View className={`rounded-[15px] p-[3px] ${invalid ? 'bg-danger-card' : focused ? 'bg-accent-tag' : ''}`}>{input}</View>;
  if (!clearable && !showIcon && !showTrailing) return input;
  return (
    <View className="justify-center">
      {input}
      {showIcon ? (
        <View testID="text-field-icon" pointerEvents="none" className="absolute left-3">
          <Icon name={icon} size={22} color={colors['text-muted']} />
        </View>
      ) : null}
      {showClear ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Clear ${rest.accessibilityLabel ?? 'text'}`}
          onPress={clear}
          hitSlop={4}
          className="active:opacity-60 absolute right-1 h-12 w-10 items-center justify-center">
          <Icon name="close-circle" size={20} color={colors['text-muted']} />
        </Pressable>
      ) : null}
      {showTrailing ? (
        <View
          testID="text-field-trailing"
          pointerEvents="box-none"
          onLayout={(e) => setTrailingWidth(e.nativeEvent.layout.width)}
          className={`absolute right-0 flex-row items-center gap-3 ${isLarge ? 'pr-4' : 'pr-3'}`}>
          {trailing}
        </View>
      ) : null}
    </View>
  );
}
