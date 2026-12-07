import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/Icon';
import { PageBackButton } from '@/components/ui/PageChrome';
import { isLandscape } from '@/features/map/layout';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { inviteUser, requestToJoin } from './api';
import { noteInvitesChanged } from './invites-changed';
import { parseCode, scanMessage, type ScannedCode } from './codes';
import { CAMERA_DENIED, CAMERA_DENIED_ASK, inviteSent, JOIN_CODE_SHEET, NOT_AN_RTAP_CODE, requestSent, SCAN_LOOKING, SCAN_NO_MISSION, SCAN_PROMPT, SCAN_SENDING, SCAN_TITLE, sharingMessage } from './messages';
import type { ScanWant } from './open-scanner';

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
  const { width, height } = useWindowDimensions();
  const { colors } = useTheme();
  // A teammate's code is only scanned from Team, which iOS shows as a modal card: the scanner then opens over it.
  const overModal = Platform.OS === 'ios' && want === 'person';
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
  const landscape = isLandscape(width, height);
  const f = scanFrame(width, height, insets, landscape);
  const title = (
    <Text accessibilityRole="header" className="font-mono-bold text-[15px] uppercase tracking-[5px] text-text">
      {SCAN_TITLE[want]}
    </Text>
  );
  const prompt = denied ? (
    <View className={`gap-3 ${landscape ? 'items-start' : 'items-center'}`}>
      <Text className={`text-base leading-6 text-text-body ${landscape ? '' : 'text-center'}`}>{settingsOnly ? CAMERA_DENIED : CAMERA_DENIED_ASK}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={settingsOnly ? 'Open Settings' : 'Allow camera'}
        onPress={() => void (settingsOnly ? Linking.openSettings() : requestPermission())}
        className="min-h-11 items-center justify-center rounded-xl bg-accent px-5 active:opacity-60">
        <Text className="text-base font-bold text-on-accent">{settingsOnly ? 'Open Settings' : 'Allow camera'}</Text>
      </Pressable>
    </View>
  ) : (
    <View className="gap-2">
      <Text className={`text-xl font-bold text-text ${landscape ? '' : 'text-center'}`}>{SCAN_PROMPT[want].heading}</Text>
      <Text className={`text-base leading-6 text-text-body ${landscape ? '' : 'text-center'}`}>{SCAN_PROMPT[want].body}</Text>
      {message ? <Text className={`pt-1 text-base font-semibold text-danger ${landscape ? '' : 'text-center'}`}>{message}</Text> : null}
    </View>
  );
  // What the scanner is doing: looking (an amber dot), or sending what it read (a spinner).
  const status = denied ? null : (
    <View testID="scan-status" className="h-12 flex-row items-center gap-3 rounded-full border border-border bg-surface-chrome px-5">
      {sending ? <ActivityIndicator testID="scan-sending" size="small" color={colors.accent} /> : <View className="h-2.5 w-2.5 rounded-full bg-accent" />}
      <Text className="font-mono-bold text-[13px] uppercase tracking-[3px] text-text">{sending ? SCAN_SENDING[want] : SCAN_LOOKING}</Text>
    </View>
  );
  // Joining, a code can be typed instead (a host who sent it in a message, or a QR that won't scan).
  const enterCode =
    want === 'mission' ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={JOIN_CODE_SHEET.button}
        onPress={() => router.push('/missions/join-code')}
        className="h-12 flex-row items-center gap-2 rounded-full border border-border bg-surface-chrome px-5 active:opacity-60">
        <Icon name="keyboard-outline" size={20} color={colors.text} />
        <Text className="font-mono-bold text-[13px] uppercase tracking-[3px] text-text">{JOIN_CODE_SHEET.button}</Text>
      </Pressable>
    ) : null;
  return (
    <View testID="scan-screen" className="flex-1 bg-surface-sunken">
      {permission?.granted ? (
        <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={(r) => void onScanned(r)} />
      ) : null}
      <Viewfinder frame={f} width={width} height={height} scanning={!denied} />
      {landscape ? (
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: f.left + f.size + 48, right: insets.right + 24 }} className="justify-center gap-5">
          {title}
          {prompt}
          <View className="items-start gap-3 pt-1">
            {status}
            {enterCode}
          </View>
        </View>
      ) : (
        <>
          <View style={{ position: 'absolute', top: insets.top + 8, left: 0, right: 0, height: TOP_ROW_HEIGHT }} className="items-center justify-center" pointerEvents="none">
            {title}
          </View>
          <View style={{ position: 'absolute', top: f.top + f.size + 36, left: insets.left + 24, right: insets.right + 24 }}>{prompt}</View>
          <View style={{ position: 'absolute', bottom: insets.bottom + 24, left: 0, right: 0 }} className="items-center gap-3">
            {status}
            {enterCode}
          </View>
        </>
      )}
      <View style={{ position: 'absolute', top: insets.top + (landscape ? 16 : 8), left: insets.left + 16 }}>
        {/* The app's Back, as on every page that isn't the map (see PageChrome); the dimmed camera keeps it legible. On iOS,
            opened from Team it sits over Team's modal card, so it closes with ✕ like a modal (Android slides it in as a page). */}
        <PageBackButton onPress={() => router.back()} close={overModal} />
      </View>
    </View>
  );
}

/** The top row: Back, and the title across from it in portrait. */
const TOP_ROW_HEIGHT = 44;
/** The corner brackets: arm length, stroke and outer radius (points). */
const BRACKET = { arm: 44, stroke: 4, radius: 22 } as const;
/** How long the scan line takes to cross the window one way. */
const SWEEP_MS = 1800;

type Frame = { left: number; top: number; size: number };

/** The window's corner radius: the brackets' inner curve, so no square corner shows outside them. */
export const HOLE_RADIUS = BRACKET.radius - BRACKET.stroke;

/** The screen with a rounded square cut out of it (even-odd fill: the inner path is a hole). */
export function dimPath(width: number, height: number, { left, top, size }: Frame): string {
  const r = HOLE_RADIUS;
  const right = left + size;
  const bottom = top + size;
  return [
    `M0 0H${width}V${height}H0Z`,
    `M${left + r} ${top}H${right - r}A${r} ${r} 0 0 1 ${right} ${top + r}`,
    `V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}`,
    `H${left + r}A${r} ${r} 0 0 1 ${left} ${bottom - r}`,
    `V${top + r}A${r} ${r} 0 0 1 ${left + r} ${top}Z`,
  ].join('');
}

/**
 * Where the scan window sits. Portrait: centered across, a little above the middle, under the title. Landscape: on the
 * left of center, the words on its right.
 */
export function scanFrame(width: number, height: number, insets: { top: number; bottom: number; left: number; right: number }, landscape: boolean): Frame {
  if (landscape) {
    const size = Math.min(Math.round(height * 0.64), 300);
    return { size, top: Math.round((height - size) / 2), left: Math.max(insets.left + 96, Math.round(width * 0.38 - size / 2)) };
  }
  const size = Math.min(width - 112, 300);
  return { size, left: Math.round((width - size) / 2), top: Math.max(insets.top + 96, Math.round(height * 0.44 - size / 2)) };
}

/** The camera dimmed around a clear square, amber brackets at its corners, and a line sweeping it while it looks. */
function Viewfinder({ frame: { left, top, size }, width, height, scanning }: { frame: Frame; width: number; height: number; scanning: boolean }) {
  const sweep = useSharedValue(0);
  useEffect(() => {
    sweep.value = withRepeat(withTiming(1, { duration: SWEEP_MS, easing: Easing.inOut(Easing.quad) }), -1, true);
    return () => cancelAnimation(sweep);
  }, [sweep]);
  const lineStyle = useAnimatedStyle(() => ({ transform: [{ translateY: 16 + sweep.value * (size - 32) }] }));
  const { arm, stroke, radius } = BRACKET;
  return (
    <View testID="scan-viewfinder" pointerEvents="none" style={StyleSheet.absoluteFill}>
      {/* One shape with the window cut out, so the hole's corners round to match the brackets (Views can't cut a rounded hole). */}
      <Svg testID="scan-dim" width={width} height={height} style={StyleSheet.absoluteFill}>
        <Path d={dimPath(width, height, { left, top, size })} fill="black" fillOpacity={0.6} fillRule="evenodd" />
      </Svg>
      <View style={{ position: 'absolute', left, top, width: size, height: size, borderRadius: HOLE_RADIUS }} className="bg-white/5">
        {scanning ? (
          <Animated.View testID="scan-line" style={[{ position: 'absolute', left: 16, right: 16, top: -6, height: 12 }, lineStyle]} className="justify-center">
            <View className="absolute inset-x-0 h-3 rounded-full bg-accent-tag" />
            <View className="h-0.5 rounded-full bg-accent" />
          </Animated.View>
        ) : null}
        {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
          <View
            key={c}
            className="border-accent"
            style={{
              position: 'absolute',
              width: arm,
              height: arm,
              [c[0] === 't' ? 'top' : 'bottom']: -stroke,
              [c[1] === 'l' ? 'left' : 'right']: -stroke,
              [c[0] === 't' ? 'borderTopWidth' : 'borderBottomWidth']: stroke,
              [c[1] === 'l' ? 'borderLeftWidth' : 'borderRightWidth']: stroke,
              [`border${c[0] === 't' ? 'Top' : 'Bottom'}${c[1] === 'l' ? 'Left' : 'Right'}Radius`]: radius,
            }}
          />
        ))}
      </View>
    </View>
  );
}

type Sent = { ok: true; toast: string } | { ok: false; message: string };

/** Sends what a right-kind code asks for: an invite to `missionId`, or a request to join. */
async function send(scanned: ScannedCode, missionId: string | undefined): Promise<Sent> {
  if (scanned.kind === 'person') {
    if (!missionId) return { ok: false, message: SCAN_NO_MISSION };
    const r = await inviteUser(missionId, scanned.publicId);
    if (!r.ok) return { ok: false, message: sharingMessage(r.error, 'invite') };
    noteInvitesChanged(missionId);
    return { ok: true, toast: inviteSent(r.value.invited_user.preferred_callsign || scanned.publicId) };
  }
  if (scanned.kind === 'mission') {
    const r = await requestToJoin(scanned.code);
    if (!r.ok) return { ok: false, message: sharingMessage(r.error, 'join') };
    return { ok: true, toast: requestSent(r.value.mission_name) };
  }
  return { ok: false, message: NOT_AN_RTAP_CODE };
}
