import { router, useNavigationContainerRef, usePathname } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { SlideInRight, SlideOutRight } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/ui/Icon';
import { Toast } from '@/components/ui/Toast';
import { AuthButton } from '@/features/account/ui/AuthButton';
import { AuthScreen, useAuthLandscape } from '@/features/account/ui/AuthScreen';
import { FormError } from '@/features/account/ui/FormError';
import { Choice } from '@/features/sharing/JoinChoiceSheet';
import { useAccount } from '@/stores/account';
import { useProfile } from '@/stores/profile';
import { useTerms } from '@/stores/terms';
import { useTheme } from '@/theme/ThemeProvider';

import { agree } from './agree';
import bundled from './bundled-legal.json';
import { markdownBlocks, type Block } from './markdown-blocks';
import { CHANGED, EYEBROW, FAILED, SUBTITLE, TITLE } from './messages';
import { refreshLegal } from './refresh-legal';
import { screensOverMap } from './screens-over-map';
import { currentDocs, gateFor, type Gate, type LegalDoc, type LegalPair } from './terms-state';

/** Delete account opens over the gate: it hides there, so the account can still be deleted. */
const DELETE_PATH = '/account/delete';

const MESSAGE = { changed: CHANGED, failed: FAILED } as const;

/**
 * The gate to show now (null for none), decided from the stores while rendering (they hydrate synchronously), so
 * nothing flashes either way. Hidden on Delete account, which opens over it.
 */
function useShownGate(): { gate: Exclude<Gate, 'none'>; docs: LegalPair } | null {
  const agreed = useTerms((s) => s.agreed);
  const latest = useTerms((s) => s.latest);
  const pending = useTerms((s) => s.pendingAccount);
  const userId = useAccount((s) => s.user?.id ?? null);
  const accountNeedsTerms = useAccount((s) => s.user?.needs_terms === true);
  const seenBefore = useProfile((s) => s.landingSeen);
  const path = usePathname();
  const current = useMemo(() => currentDocs(latest, bundled as LegalPair | null), [latest]);
  const accountPending = pending !== null && pending.userId === userId ? pending : null;
  const gate = gateFor({ agreed, current, accountNeedsTerms, accountPending, seenBefore });
  if (gate === 'none' || !current || path === DELETE_PATH) return null;
  return { gate, docs: current };
}

/**
 * Over the whole app until the device (and, signed in, the account) has agreed to the current Terms and Privacy.
 * Modal to VoiceOver (iOS); `BehindTermsGate` hides the app under it from TalkBack (Android). A toast shows on it, since
 * it covers the screen that raised it (Account deleted, with the signed-out gate still up).
 */
export function TermsGate() {
  useRefreshWhenAccountBehind();
  const shown = useShownGate();
  if (!shown) return null;
  return (
    <View testID="terms-gate" style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <GateScreen gate={shown.gate} docs={shown.docs} />
      <GateToast />
    </View>
  );
}

/** The toast, at the top of the gate as on a full screen. */
function GateToast() {
  const insets = useSafeAreaInsets();
  const landscape = useAuthLandscape();
  return <Toast top={insets.top + 8} landscape={landscape} />;
}

/** Wraps the app under the gate: while the gate shows, screen readers can't reach anything in it. */
export function BehindTermsGate({ children }: { children: ReactNode }) {
  const hidden = useShownGate() !== null;
  return (
    <View
      testID="behind-terms-gate"
      style={styles.fill}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={hidden}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });

/**
 * When the server says the account is behind (a 403 or the live socket's 4009), fetches its current text, so the gate
 * shows it and Agree sends those versions (no 409 round trip). Launch already fetches it (`useLegalRefresh`).
 */
function useRefreshWhenAccountBehind(): void {
  const behind = useAccount((s) => s.user?.needs_terms === true);
  const was = useRef(behind);
  useEffect(() => {
    if (behind && !was.current) void refreshLegal();
    was.current = behind;
  }, [behind]);
}

function GateScreen({ gate, docs }: { gate: Exclude<Gate, 'none'>; docs: LegalPair }) {
  const signedIn = useAccount((s) => s.user !== null);
  const [reading, setReading] = useState<LegalDoc['kind'] | null>(null);
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const landscape = useAuthLandscape();

  // Nothing stays open over the app under the gate: sheets and pages close as it opens. An open map stays, so after
  // Agree the person is back on it and its live locations reconnect.
  const navigation = useNavigationContainerRef();
  useEffect(() => {
    const over = screensOverMap(navigation.getRootState());
    if (over > 0) router.dismiss(over);
  }, [navigation]);

  // Android's back button never leaves the gate; reading a document, it goes back to the list.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setReading(null);
      return true;
    });
    return () => sub.remove();
  }, []);

  const onAgree = async () => {
    if (busy) return;
    setMessage(null);
    setBusy(true);
    const result = await agree(gate, docs);
    setBusy(false);
    if (result !== 'ok') setMessage(MESSAGE[result]);
  };

  const onSignOut = async () => {
    setSigningOut(true);
    await useAccount.getState().signOut();
    setSigningOut(false);
  };

  const agreeButton = (style?: { flex: number }) => <AuthButton title="Agree" variant="primary" onPress={() => void onAgree()} busy={busy} style={style} />;
  const signOutButton = (style?: { flex: number }) => (
    <AuthButton title="Sign out" variant="secondary" icon="logout" onPress={() => void onSignOut()} busy={signingOut} style={style} />
  );

  const doc = reading ? docs[reading] : null;

  const list = (
    <AuthScreen eyebrow={EYEBROW[gate]} title={TITLE} subtitle={SUBTITLE[gate]} mark="small" spread>
      <View className="flex-1">
        <DocumentList docs={docs} onOpen={setReading} />
        <View className={`flex-1 ${landscape ? 'min-h-4' : 'min-h-6'}`} />
        {/* Pinned low. Portrait: Agree, then Sign out under it. Landscape: Sign out beside Agree. Delete account last. */}
        <View testID="terms-actions" className="gap-3">
          {signedIn && landscape ? (
            <View testID="terms-actions-row" className="flex-row gap-3">
              {signOutButton({ flex: 1 })}
              {agreeButton({ flex: 1.3 })}
            </View>
          ) : (
            agreeButton()
          )}
          <FormError message={message} />
          {signedIn && !landscape ? signOutButton() : null}
          {signedIn ? <DeleteAccountLink /> : null}
        </View>
      </View>
    </AuthScreen>
  );

  // A document slides in over the list as a pushed screen would (the gate is over the app's stack, so it can't push
  // one), and back out on Back. The list stays under it, out of a screen reader's reach meanwhile.
  return (
    <View style={styles.fill}>
      <View
        testID="terms-list"
        style={styles.fill}
        importantForAccessibility={doc ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={doc !== null}>
        {list}
      </View>
      {doc ? (
        <Animated.View testID="terms-reading" entering={SlideInRight.duration(280)} exiting={SlideOutRight.duration(220)} style={StyleSheet.absoluteFill}>
          <AuthScreen topTitle={TITLE} title={doc.title} subtitle={`Updated ${doc.version}`} compact onBack={() => setReading(null)}>
            <DocumentBody body={doc.body} />
          </AuthScreen>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** The two documents, each its own card as Join a mission's choices are: an icon, the title, when it was updated, a chevron. */
const DOC_ICON: Record<LegalDoc['kind'], IconName> = { terms: 'file-document-outline', privacy: 'shield-lock-outline' };

function DocumentList({ docs, onOpen }: { docs: LegalPair; onOpen: (kind: LegalDoc['kind']) => void }) {
  return (
    <View testID="terms-documents" className="gap-2.5">
      {([docs.terms, docs.privacy] as const).map((doc) => (
        <Choice key={doc.kind} icon={DOC_ICON[doc.kind]} title={doc.title} text={`Updated ${doc.version}`} disabled={false} onPress={() => onOpen(doc.kind)} />
      ))}
    </View>
  );
}

/** A document's Markdown as plain blocks: headings, paragraphs and bullets. */
function DocumentBody({ body }: { body: string }) {
  const blocks = useMemo(() => markdownBlocks(body), [body]);
  return (
    <View testID="terms-document" className="gap-3">
      {blocks.map((block, i) =>
        block.kind === 'heading' ? (
          <Text key={i} accessibilityRole="header" className="mt-2 font-mono-bold text-lg text-text">
            {block.text}
          </Text>
        ) : block.kind === 'bullet' ? (
          <View key={i} className="flex-row gap-2 pl-1">
            <Text className="font-mono text-base leading-6 text-text-muted">•</Text>
            <Text className="shrink font-mono text-base leading-6 text-text">
              <BlockText block={block} />
            </Text>
          </View>
        ) : (
          <Text key={i} className="font-mono text-base leading-6 text-text">
            <BlockText block={block} />
          </Text>
        ),
      )}
    </View>
  );
}

/** A block's text; its links in amber, shown by their label, opening when tapped (the support address opens email). */
function BlockText({ block }: { block: Block }) {
  if (!block.runs) return <>{block.text}</>;
  return (
    <>
      {block.runs.map((run, i) =>
        run.url ? (
          <Text key={i} accessibilityRole="link" onPress={() => void Linking.openURL(run.url!).catch(() => {})} className="text-accent underline">
            {run.text}
          </Text>
        ) : (
          run.text
        ),
      )}
    </>
  );
}

/** Delete account, small and red under the buttons: the account can be deleted without agreeing. */
function DeleteAccountLink() {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Delete account"
      onPress={() => router.push({ pathname: DELETE_PATH, params: { screens: '1' } })}
      hitSlop={8}
      className="active:opacity-60 min-h-11 flex-row items-center justify-center gap-1.5 self-center px-2">
      <Icon name="trash-can-outline" size={16} color={colors.danger} />
      <Text className="text-sm font-semibold text-danger">Delete account</Text>
    </Pressable>
  );
}
