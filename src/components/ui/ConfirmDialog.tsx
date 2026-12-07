import { Modal, Pressable, Text, View } from 'react-native';

type Props = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Shown under the message when the action failed; the dialog stays open to retry. */
  error?: string | null;
  /** Danger (default): a red confirm for destructive actions. Accent: an amber confirm for a choice that isn't one. */
  tone?: 'danger' | 'accent';
  /** A second way to go ahead (red), under the confirm: the buttons then stack, Cancel last. */
  secondaryLabel?: string;
  /** The button that backs out: Cancel, unless that would read oddly beside the confirm ("Cancel request"). */
  cancelLabel?: string;
  onSecondary?: () => void;
};

/**
 * A centered confirmation: red confirm (amber with `tone="accent"`), outlined Cancel. With a second action the buttons
 * stack: confirm, the second action (red), then Cancel. Tapping outside cancels.
 */
export function ConfirmDialog({ visible, title, message, confirmLabel, onConfirm, onCancel, error, tone = 'danger', secondaryLabel, onSecondary, cancelLabel = 'Cancel' }: Props) {
  const accent = tone === 'accent';
  const stacked = secondaryLabel !== undefined && onSecondary !== undefined;
  const cancel = (
    <Pressable
      accessibilityRole="button"
      onPress={onCancel}
      className={`items-center rounded-xl border border-border bg-surface px-4 py-3 active:opacity-60 ${stacked ? '' : 'flex-1'}`}>
      <Text className="font-semibold text-text">{cancelLabel}</Text>
    </Pressable>
  );
  const confirm = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={confirmLabel}
      onPress={onConfirm}
      className={`items-center rounded-xl px-4 py-3 active:opacity-60 ${stacked ? '' : 'flex-1'} ${accent ? 'bg-accent' : 'bg-danger-strong'}`}>
      <Text className={`font-bold ${accent ? 'text-on-accent' : 'text-text'}`}>{confirmLabel}</Text>
    </Pressable>
  );
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} supportedOrientations={['portrait', 'landscape']}>
      <View className="flex-1 items-center justify-center px-6">
        {/* pressed-feedback-exempt: the backdrop behind the dialog, not a visible control */}
        <Pressable accessibilityLabel={cancelLabel} onPress={onCancel} className="absolute inset-0 bg-surface-chrome" />
        <View accessibilityViewIsModal className="w-full max-w-sm gap-3 rounded-2xl border border-border bg-surface-raised p-5">
          <Text accessibilityRole="header" className="text-lg font-bold text-text">
            {title}
          </Text>
          <Text className="text-base text-text-muted">{message}</Text>
          {error ? <Text className="text-sm text-danger">{error}</Text> : null}
          {stacked ? (
            <View className="mt-2 gap-3">
              {confirm}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={secondaryLabel}
                onPress={onSecondary}
                className="items-center rounded-xl bg-danger-strong px-4 py-3 active:opacity-60">
                <Text className="font-bold text-text">{secondaryLabel}</Text>
              </Pressable>
              {cancel}
            </View>
          ) : (
            <View className="mt-2 flex-row gap-3">
              {cancel}
              {confirm}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}
