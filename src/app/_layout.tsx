import '../global.css';

import { JetBrainsMono_500Medium, JetBrainsMono_700Bold, JetBrainsMono_800ExtraBold, useFonts } from '@expo-google-fonts/jetbrains-mono';
import { DarkTheme, ThemeProvider as NavigationThemeProvider, Stack, type Theme as NavigationTheme } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { startCallsignFollowsAccount } from '@/features/account/phone-switch';
// Defines the background location task at module scope, so a launch by the system without the UI has it (and stops
// updates left running from before: only the process whose open map started them may send).
import '@/features/live/background/task';
import { startBackgroundSharingFollowsApp } from '@/features/live/background/controller';
import { startStopNoticeFollowsApp } from '@/features/live/use-owner-stop';
import { useCallsignFlush } from '@/features/account/use-callsign-flush';
import { useLiveDeleteRetry } from '@/features/live/use-live-delete-retry';
import { useInvitesFollowInbox } from '@/features/sharing/inbox';
import { useInvitesRefresh } from '@/features/sharing/use-invites';
import { useMeRefresh } from '@/features/account/use-me-refresh';
import { usePendingAgreementSend } from '@/features/terms/pending-agreement';
import { BehindTermsGate, TermsGate } from '@/features/terms/TermsGate';
import { useLegalRefresh } from '@/features/terms/use-legal-refresh';
import { usePurchasesSync } from '@/features/purchases/use-purchases-sync';
import { isLandscape } from '@/features/map/layout';
import { useSync } from '@/features/sync/use-sync';
import { useAppCommandContext } from '@/lib/db/app-command-context';
import { setInitialDatabaseFile } from '@/lib/db/app-database';
import { CommandContextProvider } from '@/lib/db/command-context-provider';
import { initMonitoring, wrapRoot } from '@/lib/monitoring/sentry';
import { migrateTokens } from '@/lib/api/client';
import { useAccount } from '@/stores/account';
import { adoptSignedIn, fileOnLaunch, usePhoneAccounts } from '@/stores/phone-accounts';
import { useProfile } from '@/stores/profile';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';

initMonitoring();
// The open account's missions file. The store hydrates synchronously, so it's known before anything opens a file.
setInitialDatabaseFile(fileOnLaunch(usePhoneAccounts.getState()));
void SplashScreen.preventAutoHideAsync();

// The app's form sheet (New mission, Invite by ID, the mission code, My code, the app menu; see FormSheet). Android draws no grabber (FormSheet adds one) and defaults to square corners: 28 is Material 3's sheet radius.
// The content background is square there too, so it takes the same radius or it hides the rounded sheet.
const SHEET_RADIUS = 28;
const ANDROID_SHEET = Platform.OS === 'android';

function ThemedStack() {
  const { colors } = useTheme();
  const missionSheet = {
    presentation: 'formSheet',
    sheetAllowedDetents: 'fitToContents',
    sheetGrabberVisible: true,
    ...(ANDROID_SHEET
      ? {
          sheetCornerRadius: SHEET_RADIUS,
          contentStyle: { backgroundColor: colors.surface, borderTopLeftRadius: SHEET_RADIUS, borderTopRightRadius: SHEET_RADIUS },
        }
      : null),
  } as const;
  // A full page shown as a modal, closed with ✕: iOS slides up a card; Android has no card, so it slides up full screen.
  const pageModal = { presentation: 'modal', ...(ANDROID_SHEET ? { animation: 'slide_from_bottom' as const } : null) } as const;
  // The navigation library's own theme. Without it the native stack's container (the view behind the screens) is its
  // light default, near-white, and shows at the rounded corners iOS gives a screen while it slides in or out.
  const navigationTheme = useMemo<NavigationTheme>(
    () => ({ ...DarkTheme, colors: { ...DarkTheme.colors, background: colors.surface, card: colors.surface } }),
    [colors.surface],
  );
  return (
    <NavigationThemeProvider value={navigationTheme}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }}>
        {/* First launch: it fades in and out, with nothing to swipe back to. */}
        <Stack.Screen name="welcome" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="missions/new" options={missionSheet} />
        <Stack.Screen name="missions/actions/[missionId]" options={missionSheet} />
        <Stack.Screen name="missions/join" options={missionSheet} />
        <Stack.Screen name="missions/join-code" options={missionSheet} />
        <Stack.Screen name="missions/not-live/[missionId]" options={missionSheet} />
        <Stack.Screen name="missions/cancel-request/[requestId]" options={missionSheet} />
        {/* No staying on a mission that's gone: no swipe away (the back button goes to Missions). */}
        <Stack.Screen name="missions/gone/[missionId]" options={{ ...missionSheet, gestureEnabled: false }} />
        <Stack.Screen name="overlay/delete/[overlayId]" options={missionSheet} />
        <Stack.Screen name="team/invite/[missionId]" options={missionSheet} />
        <Stack.Screen name="team/code/[missionId]" options={missionSheet} />
        <Stack.Screen name="team/cover/[missionId]" options={missionSheet} />
        <Stack.Screen name="team/plan-needed/[missionId]" options={missionSheet} />
        <Stack.Screen name="team/confirm/[missionId]" options={missionSheet} />
        <Stack.Screen name="team/background/[missionId]" options={missionSheet} />
        <Stack.Screen name="team/invite-choice/[missionId]" options={missionSheet} />
        <Stack.Screen name="team/stop-help" options={missionSheet} />
        <Stack.Screen name="account/code" options={missionSheet} />
        <Stack.Screen name="account/callsign" options={missionSheet} />
        <Stack.Screen name="account/name" options={missionSheet} />
        <Stack.Screen name="account/combine" options={missionSheet} />
        <Stack.Screen name="menu" options={missionSheet} />
        {/* Room to explain: a full sheet, the same in portrait and landscape. */}
        <Stack.Screen name="callsign" options={{ presentation: 'modal' }} />
        <Stack.Screen name="settings" options={pageModal} />
        <Stack.Screen name="team/[missionId]" options={pageModal} />
        {/* Callsign, rank and role: a page over Team (a role list and a preview are too much for a sheet). */}
        <Stack.Screen name="team/identity/[missionId]" options={pageModal} />
        {/* Over Account, or from the sheet saying a host has nothing to start with. */}
        <Stack.Screen name="plans" options={pageModal} />
        {/* Full screen, over the welcome or the map. Sign in from the welcome replaced it: nothing to swipe back to. */}
        <Stack.Screen name="account/sign-in" />
        <Stack.Screen name="account/restore" options={{ gestureEnabled: false }} />
        <Stack.Screen name="account/register" />
        <Stack.Screen name="account/confirm" options={{ gestureEnabled: false }} />
        <Stack.Screen name="account/forgot" options={{ gestureEnabled: false }} />
        <Stack.Screen name="account/index" />
        <Stack.Screen name="account/change-password" options={{ gestureEnabled: false }} />
        <Stack.Screen name="account/delete" />
        {/* Edge swipes belong to the map, never to navigation. */}
        <Stack.Screen name="missions/[missionId]" options={{ gestureEnabled: false }} />
      </Stack>
    </NavigationThemeProvider>
  );
}

export default wrapRoot(RootLayout);

function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ JetBrainsMono_500Medium, JetBrainsMono_700Bold, JetBrainsMono_800ExtraBold });
  // A font failure falls back to the system font rather than blocking the app.
  const ready = fontsLoaded || fontError !== null;
  const { width, height } = useWindowDimensions();
  // iOS hides the status bar in landscape itself; Android keeps it unless asked, taking room from the map.
  const hideStatusBar = Platform.OS === 'android' && isLandscape(width, height);

  useCallsignFlush();
  useLiveDeleteRetry();
  useMeRefresh();
  useLegalRefresh();
  usePendingAgreementSend();
  usePurchasesSync();
  useInvitesRefresh();
  useSync();
  const commandContext = useAppCommandContext();

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  // Both stores hydrate synchronously from kv-store, so they're ready here. A landing screen already seen means an
  // install from before accounts, which gets the accounts note once. Someone signed in on an install from before the
  // phone's list of accounts owns the file that is open (rtap.db). From then on the open account's callsign on that
  // list follows the phone's.
  useEffect(() => {
    const account = useAccount.getState();
    adoptSignedIn(account.user);
    startCallsignFollowsAccount();
    // Background location sharing stops on sign-out and on an account switch, with or without a map open.
    startBackgroundSharingFollowsApp();
    // An owner's stop that turned sharing off while the device was locked: its notice shows once the app is in front.
    startStopNoticeFollowsApp();
    account.initAccountsNote(useProfile.getState().landingSeen);
    // Then, for whoever is still signed in, make their tokens readable while the device is locked (once).
    void account.forgetOrphanTokens().then(migrateTokens);
  }, []);

  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* Reports the keyboard as it starts to open on Android too (the menu panel follows it). The app is edge to edge:
          without the translucent flags Android would move it out from under the status and navigation bars. */}
      <KeyboardProvider statusBarTranslucent navigationBarTranslucent preserveEdgeToEdge>
        <CommandContextProvider value={commandContext}>
          <InboxFollower />
          <ThemeProvider theme="dark">
            <StatusBar style="light" hidden={hideStatusBar} />
            <BehindTermsGate>
              <ThemedStack />
            </BehindTermsGate>
            {/* Over everything until the device (and the account) has agreed to the current Terms and Privacy. */}
            <TermsGate />
          </ThemeProvider>
        </CommandContextProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

/** Fetches the user's invites and requests again whenever sync moves their inbox stamp (needs the open database). */
function InboxFollower() {
  useInvitesFollowInbox();
  return null;
}
