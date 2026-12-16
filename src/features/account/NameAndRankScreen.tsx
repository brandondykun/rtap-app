import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';

import { FieldLabel } from '@/components/ui/FieldLabel';
import { FormSheet } from '@/components/ui/FormSheet';
import { SheetButtons } from '@/components/ui/SheetButtons';
import { TextField } from '@/components/ui/TextField';
import { isLandscape } from '@/features/map/layout';
import { CALLSIGN_DEFAULT_LINE } from '@/features/sharing/messages';
import { api } from '@/lib/api/client';
import { type ApiFailure, failureMessage } from '@/lib/api/errors';
import { useAccount } from '@/stores/account';

import { request } from './request';

export const RANK_MAX = 24;
export const NAME_MAX = 40;

/** The server's own reason for a rejected field (rank, first name, last name in that order), else the generic message. */
function saveErrorMessage(failure: ApiFailure): string {
  if (failure.kind === 'api') {
    for (const field of ['rank', 'first_name', 'last_name']) {
      const message = failure.fields[field]?.[0];
      if (message) return message;
    }
  }
  return failureMessage(failure);
}

/**
 * The Name and rank sheet (from Account): rank, first name and last name, all optional, saved to the account. A failed
 * save keeps the sheet open with the reason and what was typed. A user cached before these existed opens empty.
 */
export function NameAndRankScreen() {
  const router = useRouter();
  const user = useAccount((s) => s.user);
  const [rank, setRank] = useState(user?.rank ?? '');
  const [first, setFirst] = useState(user?.first_name ?? '');
  const [last, setLast] = useState(user?.last_name ?? '');
  const [saving, setSaving] = useState(false);
  // A ref, not state: a second tap in the same frame must see the first tap's lock.
  const busy = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => router.back();

  const save = async () => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    setSaving(true);
    const body = { rank: rank.trim(), first_name: first.trim(), last_name: last.trim() };
    const result = await request(() => api.PATCH('/api/v1/me/', { body }));
    busy.current = false;
    setSaving(false);
    if ('failure' in result) {
      setError(saveErrorMessage(result.failure));
      return;
    }
    useAccount.getState().setUser(result.data);
    router.back();
  };

  // iPhone landscape shows the sheet full screen, where it can't be swiped down and the keyboard covers Cancel: the ✕
  // closes it, and the fields sit in one row so Cancel and Save fit once the keyboard is down. Each field is labelled,
  // so filled ones can be told apart; taller than the screen, the sheet scrolls.
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);

  return (
    <FormSheet testID="name-and-rank-form" title="Name and rank" onClose={close} closeButton scroll>
      <View testID="name-and-rank-fields" className={landscape ? 'flex-row gap-3' : 'gap-4'}>
        <View className={`gap-2 ${landscape ? 'flex-1' : ''}`}>
          <FieldLabel>Rank</FieldLabel>
          <TextField
            clearable
            accessibilityLabel="Rank"
            placeholder="Rank"
            value={rank}
            onChangeText={setRank}
            autoFocus
            autoCapitalize="none"
            maxLength={RANK_MAX}
            returnKeyType="next"
            invalid={error !== null}
          />
        </View>
        <View className={`gap-2 ${landscape ? 'flex-1' : ''}`}>
          <FieldLabel>First name</FieldLabel>
          <TextField
            clearable
            accessibilityLabel="First name"
            placeholder="First name"
            value={first}
            onChangeText={setFirst}
            autoCapitalize="words"
            maxLength={NAME_MAX}
            returnKeyType="next"
            invalid={error !== null}
          />
        </View>
        <View className={`gap-2 ${landscape ? 'flex-1' : ''}`}>
          <FieldLabel>Last name</FieldLabel>
          <TextField
            clearable
            accessibilityLabel="Last name"
            placeholder="Last name"
            value={last}
            onChangeText={setLast}
            autoCapitalize="words"
            maxLength={NAME_MAX}
            returnKeyType="done"
            onSubmitEditing={() => void save()}
            invalid={error !== null}
          />
        </View>
      </View>
      <Text className="text-sm text-text-muted">Only people on your missions see these, and anyone you invite or ask to join.</Text>
      <Text className="text-sm text-text-muted">{CALLSIGN_DEFAULT_LINE}</Text>
      {error ? <Text className="text-sm text-danger">{error}</Text> : null}
      <SheetButtons submitLabel="Save" busy={saving} onSubmit={() => void save()} onCancel={close} />
    </FormSheet>
  );
}
