import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { ACCOUNT_FILE_FAILED, openAccountOnPhone } from '@/features/account/phone-switch';
import { useAccount } from '@/stores/account';
import { openAccount, usePhoneAccounts, type PhoneAccount } from '@/stores/phone-accounts';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Signed out with two or more accounts remembered on this phone: whose missions are open, and a list of the others to
 * open instead, each by email with its callsign under it. A plain version until the designs. Its failure toast shows on
 * the missions screen's Toast.
 */
export function PhoneAccountPicker({ className = '' }: { className?: string }) {
  const { colors } = useTheme();
  const signedIn = useAccount((s) => s.user !== null);
  const accounts = usePhoneAccounts((s) => s.accounts);
  const open = usePhoneAccounts(openAccount);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);

  if (signedIn || accounts.length < 2) return null;
  const others = accounts.filter((a) => a.userId !== open?.userId);

  const choose = async (userId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await openAccountOnPhone(userId);
      setExpanded(false);
    } catch {
      useToast.getState().show(ACCOUNT_FILE_FAILED);
    } finally {
      setBusy(false);
    }
  };

  // The email leads (it is what tells accounts apart); the callsign, when there is one, sits under it.
  const spoken = (a: PhoneAccount) => (a.callsign ? `${a.email}, ${a.callsign}` : a.email);
  return (
    <View testID="phone-account-picker" className={`gap-2 ${className}`}>
      {/* Named above the dropdown in tracked capitals, like the account screens' field labels. */}
      <Text importantForAccessibility="no" accessibilityElementsHidden className="font-mono-bold text-xs tracking-[2px] text-text-muted">
        MISSIONS OF
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Missions of ${open ? spoken(open) : ''}. Choose account`}
        accessibilityState={{ expanded, disabled: busy }}
        disabled={busy}
        onPress={() => setExpanded((v) => !v)}
        className="active:opacity-60 min-h-11 flex-row items-center gap-2.5 rounded-xl border border-border px-3">
        <View className="flex-1 py-1.5">
          <Text numberOfLines={1} className="text-base font-bold text-text">
            {open?.email}
          </Text>
          {open?.callsign ? (
            <Text numberOfLines={1} className="text-xs text-text-muted">
              {open.callsign}
            </Text>
          ) : null}
        </View>
        <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={colors['text-muted']} />
      </Pressable>
      {expanded
        ? others.map((a) => (
            <Pressable
              key={a.userId}
              accessibilityRole="button"
              accessibilityLabel={`Open missions of ${spoken(a)}`}
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={() => void choose(a.userId)}
              className={`active:opacity-60 min-h-11 justify-center rounded-xl border border-border-subtle bg-surface px-3 py-1.5 ${busy ? 'opacity-50' : ''}`}>
              <Text numberOfLines={1} className="text-base text-text">
                {a.email}
              </Text>
              {a.callsign ? (
                <Text numberOfLines={1} className="text-xs text-text-muted">
                  {a.callsign}
                </Text>
              ) : null}
            </Pressable>
          ))
        : null}
    </View>
  );
}
