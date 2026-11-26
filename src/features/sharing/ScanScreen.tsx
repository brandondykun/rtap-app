import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { inviteUser, requestToJoin, sharingMessage } from './api';
import { NOT_AN_RTAP_CODE, parseCode, scanMessage, type ScannedCode } from './codes';
import type { ScanWant } from './open-scanner';

export const CAMERA_DENIED = 'Camera access is off. Turn it on in Settings to scan codes.';
/** Denied, but the system will still ask (Android's first denial): the user asks again from here. */
export const CAMERA_DENIED_ASK = 'Camera access is off. Allow it to scan codes.';
const NO_MISSION = "Open the scanner from a mission's Team menu to invite someone.";

const PROMPT: Record<ScanWant, string> = {
  person: "Scan a person's code to invite them.",
  mission: "Scan a mission's code to request to join.",
};

/**
 * The in-app scanner. Opened from Invite (`person`: a teammate's code, invited to `missionId`) or from Scan to join
 * (`mission`: a mission's code, a request to join it). A code of the other kind, or anything that isn't an RTAP code,
 * says so and sends nothing. A sent invite or request toasts and closes the scanner; a refusal says why and keeps it
 * open. The camera is asked for on first use; denied, it says how to turn it back on.
 */
/** How long a code whose send failed is ignored before it can be read again (the camera still sees it). */
export const RESCAN_AFTER_MS = 2000;

export function ScanScreen({ want, missionId }: { want: ScanWant; missionId?: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [message, setMessage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // The camera reports a code on every frame it sees it: each one is read once, and nothing while one is being sent. A
  // code whose send failed can be read again after a moment (not at once: the camera is still on it).
  const last = useRef<string | null>(null);
  const busy = useRef(false);
  const rescan = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (rescan.current) clearTimeout(rescan.current);
  }, []);

  // Asked by itself only on first use; once denied, the user asks again (Allow camera) or goes to Settings.
  const firstUse = permission !== null && !permission.granted && permission.canAskAgain && permission.status === 'undetermined';
  useEffect(() => {
    if (firstUse) void requestPermission();
  }, [firstUse, requestPermission]);

  const onScanned = async ({ data }: Pick<BarcodeScanningResult, 'data'>) => {
    if (busy.current || data === last.current) return;
    last.current = data;
    const scanned = parseCode(data);
    const wrong = scanMessage(want, scanned);
    if (wrong) return setMessage(wrong);
    busy.current = true;
    setSending(true);
    setMessage(null);
    const sent = await send(scanned, missionId);
    busy.current = false;
    setSending(false);
    if (!sent.ok) {
      if (rescan.current) clearTimeout(rescan.current);
      rescan.current = setTimeout(() => {
        if (last.current === data) last.current = null;
      }, RESCAN_AFTER_MS);
      return setMessage(sent.message);
    }
    useToast.getState().show(sent.toast, 'info');
    router.back();
  };

  const denied = permission !== null && !permission.granted && permission.status === 'denied';
  const settingsOnly = denied && !permission.canAskAgain;
  return (
    <View className="flex-1 bg-black">
      {permission?.granted ? (
        <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={(r) => void onScanned(r)} />
      ) : (
        <View className="flex-1" />
      )}
      <View style={{ position: 'absolute', top: insets.top + 8, left: insets.left + 16 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={() => router.back()}
          className="h-10 w-10 items-center justify-center rounded-lg border border-border bg-surface-raised active:opacity-60">
          <Icon name="close" size={20} color={colors.text} />
        </Pressable>
      </View>
      <View
        style={{ position: 'absolute', left: insets.left + 8, right: insets.right + 8, bottom: insets.bottom + 8 }}
        className="gap-3 rounded-2xl border border-border bg-surface p-4">
        {denied ? (
          <>
            <Text className="text-base text-text">{settingsOnly ? CAMERA_DENIED : CAMERA_DENIED_ASK}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={settingsOnly ? 'Open Settings' : 'Allow camera'}
              onPress={() => void (settingsOnly ? Linking.openSettings() : requestPermission())}
              className="min-h-10 items-center justify-center rounded-lg bg-accent px-4 active:opacity-60">
              <Text className="font-bold text-on-accent">{settingsOnly ? 'Open Settings' : 'Allow camera'}</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text className="text-base font-semibold text-text">{PROMPT[want]}</Text>
            {sending ? <ActivityIndicator testID="scan-sending" color={colors.accent} /> : null}
            {message ? <Text className="text-sm text-danger">{message}</Text> : null}
          </>
        )}
      </View>
    </View>
  );
}

type Sent = { ok: true; toast: string } | { ok: false; message: string };

/** Sends what a right-kind code asks for: an invite to `missionId`, or a request to join. */
async function send(scanned: ScannedCode, missionId: string | undefined): Promise<Sent> {
  if (scanned.kind === 'person') {
    if (!missionId) return { ok: false, message: NO_MISSION };
    const r = await inviteUser(missionId, scanned.publicId);
    if (!r.ok) return { ok: false, message: sharingMessage(r.error) };
    return { ok: true, toast: `Invite sent to ${r.value.invited_user.preferred_callsign || scanned.publicId}` };
  }
  if (scanned.kind === 'mission') {
    const r = await requestToJoin(scanned.code);
    if (!r.ok) return { ok: false, message: sharingMessage(r.error) };
    return { ok: true, toast: `Request sent to ${r.value.mission_name}` };
  }
  return { ok: false, message: NOT_AN_RTAP_CODE };
}
