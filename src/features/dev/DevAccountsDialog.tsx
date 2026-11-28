import { Modal, Pressable, ScrollView, Text, View } from 'react-native';

export type DevAccount = { name: string; email: string; password: string };

/** Where the test accounts come from: never committed, and loaded by Expo only in development. */
export const DEV_ACCOUNTS_HINT = 'No dev accounts set. Add EXPO_PUBLIC_DEV_ACCOUNTS=email:password,email:password to map/.env.development.local, then restart Metro.';

/**
 * The test accounts from `EXPO_PUBLIC_DEV_ACCOUNTS` (`email:password` pairs, comma separated), named User 1, User 2…
 * in order. Read only in dev builds, so a release never carries them. The default stays a static `process.env.…` access
 * so Expo inlines it.
 */
export function devAccounts(raw: string | undefined = __DEV__ ? process.env.EXPO_PUBLIC_DEV_ACCOUNTS : undefined): DevAccount[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((pair) => pair.trim())
    .filter((pair) => pair.includes(':'))
    .map((pair, i) => {
      const at = pair.indexOf(':');
      return { name: `User ${i + 1}`, email: pair.slice(0, at).trim(), password: pair.slice(at + 1) };
    });
}

/**
 * Dev builds only (Sign in's Dev accounts): a centered list of the test accounts (`devAccounts`), like the app's
 * confirm dialog; with none set, how to add them. Picking
 * one hands it back (Sign in fills in its email and password); Cancel or a tap outside closes it.
 */
export function DevAccountsDialog({
  visible,
  onPick,
  onClose,
  accounts = devAccounts(),
}: {
  visible: boolean;
  onPick: (account: DevAccount) => void;
  onClose: () => void;
  accounts?: DevAccount[];
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View className="flex-1 items-center justify-center px-6 py-10">
        {/* pressed-feedback-exempt: the backdrop behind the dialog, not a visible control */}
        <Pressable accessibilityLabel="Close dev accounts" onPress={onClose} className="absolute inset-0 bg-surface-chrome" />
        <View testID="dev-accounts" accessibilityViewIsModal className="max-h-full w-full max-w-sm gap-3 rounded-2xl border border-border bg-surface-raised p-5">
          <Text accessibilityRole="header" className="text-lg font-bold text-text">
            Dev accounts
          </Text>
          <Text className="text-sm text-text-muted">{accounts.length ? 'Fills in the email and password. Dev builds only.' : DEV_ACCOUNTS_HINT}</Text>
          <ScrollView className="shrink" contentContainerClassName="gap-2">
            {accounts.map((a) => (
              <Pressable
                key={a.email}
                accessibilityRole="button"
                accessibilityLabel={a.name}
                onPress={() => onPick(a)}
                className="rounded-xl border border-border bg-surface px-4 py-3 active:opacity-60">
                <Text className="font-semibold text-text">{a.name}</Text>
                <Text className="font-mono text-sm text-text-muted">{a.email}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <Pressable accessibilityRole="button" onPress={onClose} className="items-center rounded-xl border border-border bg-surface px-4 py-3 active:opacity-60">
            <Text className="font-semibold text-text">Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
