import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Text } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';
import { SheetButtons } from '@/components/ui/SheetButtons';
import { CodeInput } from '@/components/ui/CodeInput';
import { useInvitesStore } from '@/stores/invites';
import { useToast } from '@/stores/toast';

import { requestToJoin } from './api';
import { isJoinCode, normalizeJoinCode } from './codes';
import { JOIN_CODE_SHEET, requestSent, sharingMessage } from './messages';

/**
 * Enter code, a form sheet from Join a mission's choice or over the scanner: type a mission's join code (K7MQ-4XRT, any
 * case, dash or not) and request to join, as scanning its QR does. Sent, it closes (with the scanner, if it was over it)
 * and Missions shows the request under Joined; refused, it says why under the field and stays open.
 */
export function JoinCodeSheet() {
  const router = useRouter();
  // Opened from Join a mission's choice (in its place), or over the scanner (closed with it once sent).
  const { from } = useLocalSearchParams<{ from?: string }>();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // A ref, not state: a second tap in the same frame must see the first tap's lock.
  const busy = useRef(false);

  const send = async () => {
    if (busy.current) return;
    if (!isJoinCode(text)) return setError(JOIN_CODE_SHEET.invalid);
    busy.current = true;
    setError(null);
    setSending(true);
    const r = await requestToJoin(normalizeJoinCode(text));
    busy.current = false;
    setSending(false);
    if (!r.ok) return setError(sharingMessage(r.error, 'joinCode'));
    useToast.getState().show(requestSent(r.value.mission_name), 'info');
    void useInvitesStore.getState().refresh();
    if (from === 'choice') router.back();
    // This sheet and the scanner it opened over.
    else router.dismiss(2);
  };

  return (
    <FormSheet testID="join-code-form" title={JOIN_CODE_SHEET.title} onClose={() => router.back()}>
      {/* Eight boxes, the dash drawn between the fours: it's never typed, and a pasted code fills them all. */}
      <CodeInput
        kind="letters"
        length={8}
        group={4}
        label="Mission code"
        value={text}
        onChange={(t) => {
          setText(t);
          setError(null);
        }}
        onSubmit={() => void send()}
        error={error}
      />
      {error ? null : <Text className="text-sm text-text-muted">{JOIN_CODE_SHEET.hint}</Text>}
      <SheetButtons submitLabel={JOIN_CODE_SHEET.submit} busy={sending} onSubmit={() => void send()} onCancel={() => router.back()} />
    </FormSheet>
  );
}
