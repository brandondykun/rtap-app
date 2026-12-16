import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { FieldLabel } from '@/components/ui/FieldLabel';
import { FormSheet } from '@/components/ui/FormSheet';
import { SheetButtons } from '@/components/ui/SheetButtons';
import { TextField } from '@/components/ui/TextField';
import { CALLSIGN_DEFAULT_LINE } from '@/features/sharing/messages';
import { CALLSIGN_MAX } from '@/lib/identity/callsign';
import { useAccount } from '@/stores/account';
import { useProfile } from '@/stores/profile';

import { callsignRefusal, saveCallsign } from './callsign-sync';

/**
 * The Callsign sheet (from Account, as Name and rank is): the default callsign, saved only by Save (or Done); Cancel, the
 * ✕ or closing the sheet drops the edit. One that breaks the rule, or empties it while signed in, keeps the sheet open
 * with the reason.
 */
export function CallsignSheet() {
  const router = useRouter();
  const signedIn = useAccount((s) => s.user !== null);
  const [text, setText] = useState(() => useProfile.getState().callsign ?? '');
  const [refused, setRefused] = useState(false);
  const close = () => router.back();

  const change = (next: string) => {
    setText(next);
    setRefused(false);
  };

  const save = () => {
    if (!saveCallsign(text)) {
      setRefused(true);
      return;
    }
    router.back();
  };

  return (
    <FormSheet testID="callsign-form" title="Callsign" onClose={close} closeButton scroll>
      <View className="gap-2">
        <FieldLabel>Callsign</FieldLabel>
        <TextField
          mono
          clearable
          accessibilityLabel="Callsign"
          placeholder="e.g. VIPER 6"
          value={text}
          onChangeText={change}
          onSubmitEditing={save}
          invalid={refused}
          autoFocus
          autoCapitalize="characters"
          autoCorrect={false}
          textContentType="none"
          autoComplete="off"
          maxLength={CALLSIGN_MAX + 4}
          returnKeyType="done"
        />
        {refused ? <Text className="text-sm text-danger">{callsignRefusal(text, signedIn)}</Text> : null}
      </View>
      <Text className="text-sm text-text-muted">{CALLSIGN_DEFAULT_LINE}</Text>
      <SheetButtons submitLabel="Save" onSubmit={save} onCancel={close} />
    </FormSheet>
  );
}
