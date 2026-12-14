import { Pressable, Text, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

import { Icon, type IconName } from './Icon';

/**
 * One line of what a sheet's choice does: an icon in a small rounded tile, then its text. `text` marks its key words
 * as **bold** (brighter), the rest plain. `tone`: `good` (a green tile and check, for what's kept or still works),
 * `danger` (a red tile, and the whole line red: what can't be undone), else plain.
 */
export type SheetPoint = { icon: IconName; text: string; tone?: 'good' | 'danger' };

/** `**bold**` runs, in order: odd pieces are bold. */
const pieces = (text: string) => text.split('**');

/** A sheet's points, one under another, in place of a paragraph (the confirm steps and short sheets). */
export function SheetPoints({ points, testID }: { points: readonly SheetPoint[]; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} className="gap-3">
      {points.map((p) => {
        const tile = p.tone === 'good' ? 'bg-success-subtle' : p.tone === 'danger' ? 'bg-danger-subtle' : 'bg-surface-raised';
        const color = p.tone === 'good' ? colors.success : p.tone === 'danger' ? colors.danger : colors['text-muted'];
        const danger = p.tone === 'danger';
        return (
          <View key={p.text} className="flex-row items-start gap-3">
            <View className={`h-8 w-8 items-center justify-center rounded-lg ${tile}`}>
              <Icon name={p.icon} size={18} color={color} />
            </View>
            <Text className={`flex-1 pt-1 text-base ${danger ? 'font-semibold text-danger' : 'text-text'}`}>
              {pieces(p.text).map((piece, i) =>
                i % 2 === 1 ? (
                  <Text key={i} className="font-bold">
                    {piece}
                  </Text>
                ) : (
                  piece
                ),
              )}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** A sheet's choice: its label, red or amber, an icon before it (what it does) or an arrow after (it opens a screen). */
export type SheetChoice = { label: string; tone: 'danger' | 'accent'; onPress: () => void; icon?: IconName; arrow?: boolean; disc?: boolean };

/**
 * A short sheet's body: its points, any failure under them, then Cancel (or `cancelLabel`, "Not now" for an offer) and
 * the choice side by side; with a `second` way to go ahead (red), they stack: the choice, the second, then Cancel.
 */
export function SheetConfirm({
  points,
  message,
  confirm,
  second,
  cancelLabel = 'Cancel',
  onCancel,
  error = null,
  busy = false,
  testID,
}: {
  /** What going ahead does, as points; or `message`, one plain paragraph (Delete overlay, Reset code). */
  points?: readonly SheetPoint[];
  message?: string;
  confirm: SheetChoice;
  second?: { label: string; onPress: () => void; icon?: IconName };
  cancelLabel?: string;
  onCancel: () => void;
  error?: string | null;
  busy?: boolean;
  testID?: string;
}) {
  const { colors } = useTheme();
  const side = !second;
  const button = (
    label: string,
    onPress: () => void,
    look: string,
    text: string,
    color: string,
    /** `disc`: the icon in a dark disc, as on Start / End sharing (ShareButton). */
    extra: { icon?: IconName; arrow?: boolean; disc?: boolean } = {},
    /** Side by side, the choice gets more of the row than Cancel. */
    grow = 1,
  ) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={side ? { flex: grow } : undefined}
      className={`flex-row items-center justify-center gap-2 rounded-xl px-4 py-3 active:opacity-60 ${look} ${busy ? 'opacity-50' : ''}`}>
      {extra.icon && extra.disc ? (
        <View testID="sheet-choice-disc" className="h-7 w-7 items-center justify-center rounded-full bg-on-accent">
          <Icon name={extra.icon} size={16} color={accent ? colors.accent : color} />
        </View>
      ) : extra.icon ? (
        <Icon name={extra.icon} size={18} color={color} />
      ) : null}
      <Text className={`font-bold ${text}`}>{label}</Text>
      {extra.arrow ? <Icon name="arrow-right" size={18} color={color} /> : null}
    </Pressable>
  );
  const accent = confirm.tone === 'accent';
  const confirmButton = button(
    confirm.label,
    confirm.onPress,
    accent ? 'bg-accent' : 'bg-danger-strong',
    accent ? 'text-on-accent' : 'text-text',
    accent ? colors['on-accent'] : colors.text,
    confirm,
    1.6,
  );
  const cancel = button(cancelLabel, onCancel, 'border border-border bg-surface', 'text-text', colors.text);
  return (
    <View testID={testID} className="gap-3 pb-2">
      {points ? <SheetPoints points={points} /> : null}
      {message ? <Text className="text-base text-text-muted">{message}</Text> : null}
      {error ? <Text className="text-sm text-danger">{error}</Text> : null}
      {side ? (
        <View className="mt-2 flex-row gap-3">
          {cancel}
          {confirmButton}
        </View>
      ) : (
        <View className="mt-2 gap-3">
          {confirmButton}
          {button(second.label, second.onPress, 'bg-danger-strong', 'text-text', colors.text, second)}
          {cancel}
        </View>
      )}
    </View>
  );
}
