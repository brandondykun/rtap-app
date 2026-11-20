import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { getApiUrl } from '@/lib/api/config';
import { useAccount } from '@/stores/account';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Who is signed in, at the top of the missions: the email over the callsign and plan (or "Confirm your email"),
 * opening Account. Signed out it reads "Not signed in" with Sign in, which comes back here afterwards. Hidden when
 * this build has no account server.
 */
export function MissionsAccountRow() {
  const router = useRouter();
  const { colors } = useTheme();
  const user = useAccount((s) => s.user);
  if (getApiUrl() === null) return null;

  if (!user) {
    return (
      <Pressable
        testID="missions-account-row"
        accessibilityRole="button"
        accessibilityLabel="Not signed in. Sign in"
        // Sign in from here returns here: the menu's path closes the account screens back to what opened them.
        onPress={() => router.push({ pathname: '/account/sign-in', params: { from: 'menu' } })}
        className="active:opacity-60 min-h-14 flex-row items-center gap-3 rounded-2xl border border-border bg-surface-raised px-4 py-3">
        <Icon name="account-circle-outline" size={26} color={colors['text-muted']} />
        <Text numberOfLines={1} className="flex-1 shrink text-base text-text-muted">
          Not signed in
        </Text>
        <View className="flex-row items-center gap-1">
          <Text className="text-base font-bold text-accent">Sign in</Text>
          <Icon name="chevron-right" size={20} color={colors.accent} />
        </View>
      </Pressable>
    );
  }

  const callsign = (user.preferred_callsign ?? '').trim();
  return (
    <Pressable
      testID="missions-account-row"
      accessibilityRole="button"
      accessibilityLabel={`Account, ${user.email}`}
      onPress={() => router.push('/account')}
      className="active:opacity-60 min-h-14 flex-row items-center gap-3 rounded-2xl border border-border bg-surface-raised px-4 py-3">
      <Icon name="account-circle-outline" size={26} color={colors.accent} />
      <View className="flex-1 shrink">
        <Text numberOfLines={1} className="text-base text-text">
          {user.email}
        </Text>
        {user.email_confirmed ? (
          <Text numberOfLines={1} className="text-sm text-text-muted">
            {callsign ? `${callsign} · Free` : 'Free'}
          </Text>
        ) : (
          <Text numberOfLines={1} className="text-sm text-accent">
            Confirm your email
          </Text>
        )}
      </View>
      <Icon name="chevron-right" size={20} color={colors['text-muted']} />
    </Pressable>
  );
}
