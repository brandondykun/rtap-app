import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { callsignRefusal, saveCallsign } from '@/features/account/callsign-sync';
import { Icon } from '@/components/ui/Icon';
import { TextField } from '@/components/ui/TextField';
import { CALLSIGN_DEFAULT_LINE } from '@/features/sharing/messages';
import { CALLSIGN_MAX } from '@/lib/identity/callsign';
import { useAccount } from '@/stores/account';
import { useTheme } from '@/theme/ThemeProvider';

import { useCallsignDraft } from './use-callsign-draft';

/**
 * The Settings menu's callsign field: saved when the edit finishes (or the menu closes), shown back as stored. While
 * signed in it can't be emptied (it says one is needed). About callsigns opens the callsign sheet, which explains it and
 * can set it too.
 */
export function CallsignSetting() {
  const { colors } = useTheme();
  const { text, invalid: error, change, commit } = useCallsignDraft(saveCallsign);
  const signedIn = useAccount((s) => s.user !== null);

  return (
    <View className="gap-1">
      <TextField
        accessibilityLabel="Callsign"
        placeholder="e.g. VIPER 6"
        value={text}
        onChangeText={change}
        onSubmitEditing={commit}
        onBlur={commit}
        invalid={error}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={CALLSIGN_MAX + 4}
        returnKeyType="done"
      />
      <Text className={`text-sm ${error ? 'text-danger' : 'text-text-muted'}`}>{error ? callsignRefusal(text, signedIn) : CALLSIGN_DEFAULT_LINE}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="About callsigns"
        onPress={() => router.push('/callsign')}
        hitSlop={8}
        className="min-h-11 flex-row items-center gap-1.5 self-start active:opacity-60">
        <Icon testID="about-callsigns-icon" name="information-outline" size={20} color={colors.accent} />
        <Text className="text-base font-semibold text-accent">About callsigns</Text>
      </Pressable>
    </View>
  );
}
