import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { cancelRequest, type JoinRequest } from './api';
import { REQUEST_DECLINED, sharingMessage, WAITING_FOR_APPROVAL } from './messages';
import { useInvites } from './use-invites';

/**
 * The user's own join requests, in the Joined group on Missions (where the mission arrives once approved): a dashed
 * card each, Waiting for approval with Cancel (which asks first, in CancelRequestSheet), or Declined with Dismiss. Nothing when there are none.
 */
export function MyRequests() {
  const { requests, refresh } = useInvites();
  const [busy, setBusy] = useState<string | null>(null);
  // The guard read by every tap (state would be a stale closure in a second tap before the re-render).
  const working = useRef(false);
  const router = useRouter();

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
          onClear={() =>
            r.state === 'declined' ? void clear(r) : router.push({ pathname: '/missions/cancel-request/[requestId]', params: { requestId: r.id, name: r.mission_name } })
          }
        />
      ))}
    </View>
  );
}

/**
 * A request as a mission card still to come. Waiting stands out in amber (a dashed amber edge on an amber wash, the
 * clock in an amber tile, the line in amber); Declined keeps the same shape, plain, its mark red.
 */
function RequestCard({ request, disabled, onClear }: { request: JoinRequest; disabled: boolean; onClear: () => void }) {
  const { colors } = useTheme();
  const declined = request.state === 'declined';
  const label = declined ? 'Dismiss' : 'Cancel';
  return (
    <View
      testID="request-card"
      className={`flex-row items-center gap-4 rounded-[20px] border-2 border-dashed px-4 py-3.5 ${declined ? 'border-border bg-surface/60' : 'border-accent bg-accent-wash'}`}>
      <View className={`h-[52px] w-[52px] items-center justify-center rounded-[14px] ${declined ? 'bg-surface-raised' : 'bg-accent-selected-tag'}`}>
        <Icon name={declined ? 'close-circle-outline' : 'clock-outline'} size={28} color={declined ? colors.danger : colors.accent} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text numberOfLines={1} className="text-lg font-bold text-text">
          {request.mission_name}
        </Text>
        <Text className={`text-sm font-semibold ${declined ? 'text-text-muted' : 'text-accent'}`}>{declined ? REQUEST_DECLINED : WAITING_FOR_APPROVAL}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onClear}
        className={`h-11 items-center justify-center rounded-lg border border-border bg-surface-raised px-4 active:opacity-60 ${disabled ? 'opacity-50' : ''}`}>
        <Text className="text-sm font-semibold text-text">{label}</Text>
      </Pressable>
    </View>
  );
}
