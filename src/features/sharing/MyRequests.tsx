import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { cancelRequest, type JoinRequest } from './api';
import { CANCEL_REQUEST_TITLE, cancelRequestConfirm, REQUEST_DECLINED, sharingMessage, WAITING_FOR_APPROVAL } from './messages';
import { useInvites } from './use-invites';

/**
 * The user's own join requests, in the Joined group on Missions (where the mission arrives once approved): a dashed
 * card each, Waiting for approval with Cancel (which asks first), or Declined with Dismiss. Nothing when there are none.
 */
export function MyRequests() {
  const { requests, refresh } = useInvites();
  const [busy, setBusy] = useState<string | null>(null);
  // The guard read by every tap (state would be a stale closure in a second tap before the re-render).
  const working = useRef(false);
  // The waiting request Cancel was tapped on, until the confirm is answered.
  const [cancelling, setCancelling] = useState<JoinRequest | null>(null);

  if (requests.length === 0) return null;

  const clear = async (r: JoinRequest) => {
    if (working.current) return;
    working.current = true;
    setBusy(r.id);
    try {
      const result = await cancelRequest(r.id);
      if (!result.ok) useToast.getState().show(sharingMessage(result.error, 'cancelRequest'), 'error');
      await refresh();
    } finally {
      working.current = false;
      setBusy(null);
    }
  };

  return (
    <View testID="my-requests" className="gap-2.5">
      {requests.map((r) => (
        <RequestCard
          key={r.id}
          request={r}
          disabled={busy !== null}
          // Dismissing a declined one only tidies the list; cancelling a waiting one asks first.
          onClear={() => (r.state === 'declined' ? void clear(r) : setCancelling(r))}
        />
      ))}
      <ConfirmDialog
        visible={cancelling !== null}
        title={CANCEL_REQUEST_TITLE}
        message={cancelling ? cancelRequestConfirm(cancelling.mission_name) : ''}
        confirmLabel="Cancel request"
        cancelLabel="Keep waiting"
        onConfirm={() => {
          const r = cancelling;
          setCancelling(null);
          if (r) void clear(r);
        }}
        onCancel={() => setCancelling(null)}
      />
    </View>
  );
}

/** A request as a mission card still to come: dashed, its name, and where it stands. */
function RequestCard({ request, disabled, onClear }: { request: JoinRequest; disabled: boolean; onClear: () => void }) {
  const { colors } = useTheme();
  const declined = request.state === 'declined';
  const label = declined ? 'Dismiss' : 'Cancel';
  return (
    <View testID="request-card" className="flex-row items-center gap-3 rounded-2xl border border-dashed border-border bg-surface/60 p-3">
      <View className="h-11 w-11 items-center justify-center rounded-xl bg-surface-raised">
        <Icon name={declined ? 'close-circle-outline' : 'clock-outline'} size={22} color={declined ? colors.danger : colors['text-muted']} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-base font-bold text-text">{request.mission_name}</Text>
        <Text className="text-sm text-text-muted">{declined ? REQUEST_DECLINED : WAITING_FOR_APPROVAL}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onClear}
        className={`h-10 items-center justify-center rounded-lg border border-border bg-surface-raised px-4 active:opacity-60 ${disabled ? 'opacity-50' : ''}`}>
        <Text className="text-base font-bold text-text">{label}</Text>
      </Pressable>
    </View>
  );
}
