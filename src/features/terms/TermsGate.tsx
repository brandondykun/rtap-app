import { router, usePathname } from 'expo-router';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { AuthButton } from '@/features/account/ui/AuthButton';
import { AuthScreen } from '@/features/account/ui/AuthScreen';
import { FormError } from '@/features/account/ui/FormError';
import { useAccount } from '@/stores/account';
import { useProfile } from '@/stores/profile';
import { useTerms } from '@/stores/terms';
import { useTheme } from '@/theme/ThemeProvider';

import { agree } from './agree';
import bundled from './bundled-legal.json';
import { markdownBlocks } from './markdown-blocks';
import { CHANGED, EYEBROW, FAILED, SUBTITLE, TITLE } from './messages';
import { refreshLegal } from './refresh-legal';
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
 * Modal to VoiceOver (iOS); `BehindTermsGate` hides the app under it from TalkBack (Android).
 */
export function TermsGate() {
  useRefreshWhenAccountBehind();
  const shown = useShownGate();
  if (!shown) return null;
  return (
    <View testID="terms-gate" style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <GateScreen gate={shown.gate} docs={shown.docs} />
    </View>
  );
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

  // Nothing stays open over the app under the gate: sheets and modals close as it opens.
  useEffect(() => {
    if (router.canDismiss()) router.dismissAll();
  }, []);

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

  if (reading) {
    const doc = docs[reading];
    return (
      <AuthScreen topTitle={TITLE} title={doc.title} subtitle={`Updated ${doc.version}`} compact onBack={() => setReading(null)}>
        <DocumentBody body={doc.body} />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen eyebrow={EYEBROW[gate]} title={TITLE} subtitle={SUBTITLE[gate]}>
      <DocumentList docs={docs} onOpen={setReading} />
      <View className="gap-3">
        <AuthButton title="Agree" variant="primary" onPress={() => void onAgree()} busy={busy} />
        <FormError message={message} />
      </View>
      {signedIn ? (
        <View className="items-center gap-4">
          <View className="w-full">
            <AuthButton title="Sign out" variant="secondary" icon="logout" onPress={() => void onSignOut()} busy={signingOut} />
          </View>
          <DeleteAccountLink />
        </View>
      ) : null}
    </AuthScreen>
  );
}

/** The two documents as Account's cards show rows: the title, when it was updated, and a chevron to open it. */
function DocumentList({ docs, onOpen }: { docs: LegalPair; onOpen: (kind: LegalDoc['kind']) => void }) {
  const { colors } = useTheme();
  return (
    <View testID="terms-documents" className="overflow-hidden rounded-2xl border border-border-subtle bg-surface">
      {([docs.terms, docs.privacy] as const).map((doc, i) => (
        <Fragment key={doc.kind}>
          {i > 0 ? <View className="h-px bg-border-subtle" /> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${doc.title}, Updated ${doc.version}`}
            onPress={() => onOpen(doc.kind)}
            className="active:opacity-60 min-h-14 flex-row items-center gap-3 p-4">
            <Icon name="file-document-outline" size={22} color={colors.accent} />
            <View className="shrink grow gap-0.5">
              <Text className="text-lg font-bold text-text">{doc.title}</Text>
              <Text className="text-sm text-text-muted">{`Updated ${doc.version}`}</Text>
            </View>
            <Icon name="chevron-right" size={22} color={colors['text-muted']} />
          </Pressable>
        </Fragment>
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
            <Text className="shrink font-mono text-base leading-6 text-text">{block.text}</Text>
          </View>
        ) : (
          <Text key={i} className="font-mono text-base leading-6 text-text">
            {block.text}
          </Text>
        ),
      )}
    </View>
  );
}

/** Account's Delete account link: the account can be deleted without agreeing. */
function DeleteAccountLink() {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Delete account"
      onPress={() => router.push(DELETE_PATH)}
      hitSlop={8}
      className="active:opacity-60 min-h-12 flex-row items-center justify-center gap-2 px-4">
      <Icon name="trash-can-outline" size={20} color={colors.danger} />
      <Text className="text-lg font-bold text-danger">Delete account</Text>
    </Pressable>
  );
}
