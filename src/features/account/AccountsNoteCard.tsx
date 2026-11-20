import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useAccount } from '@/stores/account';
import { useTheme } from '@/theme/ThemeProvider';

export const ACCOUNTS_NOTE = 'New: accounts. Sign in to get ready for team sharing.';

/**
 * The one-time note for people updating from before accounts, at the top of the app menu while `accountsNote` is
 * `show`: tapping it opens Sign in, ✕ dismisses it; either answers it for good (as opening Account does).
 */
export function AccountsNoteCard({ onSignIn }: { onSignIn: () => void }) {
  const { colors } = useTheme();
  const shown = useAccount((s) => s.accountsNote === 'show');
  if (!shown) return null;
  const answer = () => useAccount.getState().answerAccountsNote();
  return (
    <View testID="accounts-note" className="flex-row items-center rounded-2xl border border-accent bg-surface-sunken">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Sign in"
        accessibilityHint={ACCOUNTS_NOTE}
        onPress={() => {
          answer();
          onSignIn();
        }}
        className="flex-1 flex-row items-center gap-3 py-3 pl-4 active:opacity-60">
        <Icon name="account-group-outline" size={22} color={colors.accent} />
        <Text className="shrink text-base text-text">{ACCOUNTS_NOTE}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss the accounts note"
        onPress={answer}
        hitSlop={8}
        className="m-2 h-10 w-10 items-center justify-center rounded-lg active:opacity-60">
        <Icon name="close" size={20} color={colors['text-muted']} />
      </Pressable>
    </View>
  );
}
