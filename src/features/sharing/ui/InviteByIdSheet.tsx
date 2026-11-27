import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { TextField } from '@/components/ui/TextField';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { inviteUser } from '../api';
import { formatPersonCode, parseCode } from '../codes';
import { INVITE_BY_ID_HINT, inviteSent, NOT_A_PUBLIC_ID, sharingMessage } from '../messages';
import { SheetTitle, TeamSheet } from './TeamSheet';

type Props = { visible: boolean; missionId: string; missionName: string; onInvited: () => void; onClose: () => void };

/**
 * Invite by ID: type a teammate's public ID (trimmed and uppercased before it's checked) and send them an invite. Sent,
 * the popup closes and Team toasts; refused, it says why under the field and stays open. Portrait: a sheet on the
 * keyboard, the hint under the field and Send invite full width; landscape: a card at the top, Send invite beside it.
 */
export function InviteByIdSheet({ visible, missionId, missionName, onInvited, onClose }: Props) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // Each opening starts empty.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setText('');
      setError(null);
    }
  }

  const send = async (close: () => void) => {
    if (sending) return;
    const scanned = parseCode(formatPersonCode(text.trim().toUpperCase()));
    if (scanned.kind !== 'person') return setError(NOT_A_PUBLIC_ID);
    setError(null);
    setSending(true);
    const r = await inviteUser(missionId, scanned.publicId);
    setSending(false);
    if (!r.ok) return setError(sharingMessage(r.error, 'invite'));
    close();
    useToast.getState().show(inviteSent(r.value.invited_user?.preferred_callsign || scanned.publicId), 'info');
    onInvited();
  };

  return (
    <TeamSheet id="invite-id" visible={visible} onClose={onClose} landscapeAt="top">
      {(close, landscape) => {
        const field = (
          <TextField
            code
            autoFocus
            accessibilityLabel="Public ID"
            placeholder="ABCD-2345"
            value={text}
            onChangeText={(t) => {
              setText(t);
              setError(null);
            }}
            onSubmitEditing={() => void send(close)}
            invalid={error !== null}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            returnKeyType="send"
          />
        );
        const button = <SendButton sending={sending} onPress={() => void send(close)} />;
        const note = error ? <FieldError text={error} /> : landscape ? null : <Text className="text-base leading-6 text-text-muted">{INVITE_BY_ID_HINT}</Text>;
        return landscape ? (
          <View className="gap-4">
            <SheetTitle label={missionName} title="Invite by ID" onClose={close} />
            <View className="flex-row items-center gap-3">
              <View className="flex-1">{field}</View>
              {button}
            </View>
            {note}
          </View>
        ) : (
          <View className="gap-5">
            <SheetTitle label={missionName} title="Invite by ID" onClose={close} />
            <View className="gap-3">
              <Text className="font-mono-bold text-[11px] tracking-[3px] text-text-muted">PUBLIC ID</Text>
              {field}
              {note}
            </View>
            {button}
          </View>
        );
      }}
    </TeamSheet>
  );
}

function SendButton({ sending, onPress }: { sending: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Send invite"
      accessibilityState={{ disabled: sending, busy: sending }}
      disabled={sending}
      onPress={onPress}
      className="h-16 flex-row items-center justify-center gap-3 rounded-xl bg-accent px-6 active:opacity-60">
      {sending ? <ActivityIndicator color={colors['on-accent']} /> : <Icon name="arrow-right" size={24} color={colors['on-accent']} />}
      <Text className="text-lg font-bold text-on-accent">Send invite</Text>
    </Pressable>
  );
}

function FieldError({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View className="flex-row gap-2">
      <View className="pt-0.5">
        <Icon name="alert-circle-outline" size={20} color={colors.danger} />
      </View>
      <Text className="flex-1 text-base leading-6 text-danger">{text}</Text>
    </View>
  );
}
