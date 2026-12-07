import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Text } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';
import { SheetButtons } from '@/components/ui/SheetButtons';
import { CodeInput } from '@/components/ui/CodeInput';
import { useToast } from '@/stores/toast';

import { inviteUser } from './api';
import { formatPersonCode, parseCode } from './codes';
import { noteInvitesChanged } from './invites-changed';
import { INVITE_BY_ID_HINT, inviteSent, NOT_A_PUBLIC_ID, sharingMessage } from './messages';

/**
 * Invite by ID, a form sheet over Team (like New mission): type a teammate's public ID (trimmed and uppercased before
 * it's checked) and send them an invite. Sent, the sheet closes and Team toasts and fetches its invites again; refused,
 * it says why under the field and stays open.
 */
export function InviteByIdScreen({ missionId }: { missionId: string }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // A ref, not state: a second tap in the same frame must see the first tap's lock.
  const busy = useRef(false);

  const send = async () => {
    if (busy.current) return;
    // The boxes hold it without its dash (ABCD2345); an ID has it (ABCD-2345).
    const scanned = parseCode(formatPersonCode(`${text.slice(0, 4)}-${text.slice(4)}`));
    if (scanned.kind !== 'person') return setError(NOT_A_PUBLIC_ID);
    busy.current = true;
    setError(null);
    setSending(true);
    const r = await inviteUser(missionId, scanned.publicId);
    busy.current = false;
    setSending(false);
    if (!r.ok) return setError(sharingMessage(r.error, 'invite'));
    noteInvitesChanged(missionId);
    useToast.getState().show(inviteSent(r.value.invited_user?.preferred_callsign || scanned.publicId), 'info');
    router.back();
  };

  return (
    <FormSheet testID="invite-id-form" title="Invite by ID" onClose={() => router.back()}>
      {/* Eight boxes, the dash drawn between the fours: it's never typed, and a pasted ID fills them all. */}
      <CodeInput
        kind="letters"
        length={8}
        group={4}
        label="Public ID"
        value={text}
        onChange={(t) => {
          setText(t);
          setError(null);
        }}
        onSubmit={() => void send()}
        error={error}
      />
      {error ? null : <Text className="text-sm text-text-muted">{INVITE_BY_ID_HINT}</Text>}
      <SheetButtons submitLabel="Send invite" busy={sending} onSubmit={() => void send()} onCancel={() => router.back()} />
    </FormSheet>
  );
}
