import { useEffect, type ReactNode } from 'react';
import { Image, Platform, Text, useWindowDimensions, View } from 'react-native';
import { useKeyboardController } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FormScroll } from '@/components/ui/FormScroll';
import { Backdrop, PAGE_LANDSCAPE_SIDE, PAGE_LEFT_SHARE, PAGE_PORTRAIT_SIDE, PageBackButton, PageEyebrow, PageTopBar, PageTopDivider } from '@/components/ui/PageChrome';
import { useScrolled } from '@/hooks/use-scrolled';
import { isLandscape } from '@/features/map/layout';

type Props = {
  /** The amber line over the title in portrait ("Welcome back"), written in capitals after a ◆. Left out, the title sits higher. */
  eyebrow?: string;
  /**
   * In place of RTAP in the pinned top bar: the screens reached from inside the app (Account, Change password, Delete
   * account, Plans, Help). Sign in and the first-run screens keep RTAP.
   */
  topTitle?: string;
  title: string;
  /** Under the title (text, or text with a link: the address and Change). In landscape the aside takes its place. */
  subtitle?: ReactNode;
  /**
   * Landscape only, under the title on the left: the links portrait keeps elsewhere ("New to RTAP? Create account",
   * "Continue without an account"). With an aside, landscape shows neither the subtitle nor the footer.
   */
  aside?: ReactNode;
  /** The back chevron's action; without it there is no back chevron (Restore: its own buttons are the ways out). */
  onBack?: () => void;
  /** At the right of the pinned top, across from Back (Account's My code, where Team has its mission code). */
  topRight?: ReactNode;
  /**
   * `warning` (Restore, pending deletion): the eyebrow in red, shown in landscape too (over the title), and no RTAP mark
   * there, so the warning stands alone.
   */
  tone?: 'default' | 'warning';
  /**
   * Landscape: false leaves out the RTAP mark, so the aside has the left half (Account's callsign card), and shows the
   * eyebrow over the title instead, as a warning does. `small` keeps the eyebrow over the title too, with a small mark
   * (logo, RTAP, the promise) low on the left in place of the big one (Terms and Privacy).
   */
  mark?: boolean | 'small';
  /**
   * Shown as a page modal (Plans): an iOS modal already starts below the status bar, so the top leaves no room for it
   * there, as Settings does. Android's modal covers the whole screen and keeps it.
   */
  modal?: boolean;
  /** A smaller title, closer to the top (Plans, whose title is a sentence and whose list needs the room). */
  compact?: boolean;
  /**
   * The form fills the page top to bottom, in both orientations, so a spacer in it can pin its buttons low (Terms and
   * Privacy). Otherwise it sits under the title (portrait) or centred (landscape).
   */
  spread?: boolean;
  /** The form: fields, buttons, errors. */
  children: ReactNode;
  /** Portrait: pinned low, centred ("New to RTAP? Create account"). Landscape: under the form, unless there is an aside. */
  footer?: ReactNode;
};

/** Landscape form: room beside the divider, and beyond the safe area at the outer edge (at least FORM_SIDE in all). */
const FORM_SIDE = 24;
const FORM_EDGE_BEYOND_SAFE_AREA = 16;
/** The primary button's height at standard text size: the keyboard keeps this much more clear below a focused field. */
const BUTTON_HEIGHT = 56;
const BUTTON_GAP = 32;

/** The account screens lay out side by side in landscape. Screens use this to place what differs (the strength meter). */
export function useAuthLandscape(): boolean {
  const { width, height } = useWindowDimensions();
  return isLandscape(width, height);
}

/**
 * The frame every account screen shares, in the welcome screen's look: contours and a grid behind, faint. Portrait: a
 * back chevron and RTAP across the top, the amber eyebrow, title and subtitle, the form, and the footer pinned low.
 * Landscape: the left half holds back, the title, the aside (or subtitle) and the RTAP mark; the right half the form.
 * Whatever does not fit scrolls, and a focused field (with room for the button under it) stays above the keyboard.
 */
export function AuthScreen({ eyebrow, topTitle, title, subtitle, aside, onBack, topRight, tone = 'default', mark = true, modal = false, compact = false, spread = false, children, footer }: Props) {
  useNoKeyboardTrackingOnIOS();
  const { width, height, fontScale } = useWindowDimensions();
  const warning = tone === 'warning';
  const eyebrowText = eyebrow ? <PageEyebrow text={eyebrow} warning={warning} /> : null;
  const safeArea = useSafeAreaInsets();
  const insets = modal && Platform.OS === 'ios' ? { ...safeArea, top: 0 } : safeArea;
  const landscape = isLandscape(width, height);
  const bottomOffset = Math.round(BUTTON_HEIGHT * Math.min(fontScale, 2)) + BUTTON_GAP;
  const formScroll = useScrolled();
  const asideScroll = useScrolled();

  if (landscape) {
    // Without the big mark (whose own eyebrow heads it), the screen's eyebrow heads the title.
    const showMark = mark === true && !warning;
    const showSmallMark = mark === 'small' && !warning;
    const leftWidth = Math.round(width * PAGE_LEFT_SHARE);
    return (
      <View testID="auth-landscape" className="flex-1 flex-row bg-surface-sunken">
        <View className="overflow-hidden border-r border-border-subtle" style={{ width: leftWidth }}>
          <Backdrop width={leftWidth} height={height} />
          {/* Back stays put at the top of the column; the rest scrolls under it. */}
          {onBack ? (
            <>
              <View testID="auth-top" style={{ paddingTop: insets.top + 20, paddingLeft: Math.max(PAGE_LANDSCAPE_SIDE, insets.left + 24), paddingRight: 24 }}>
                <View className="flex-row items-center justify-between">
                  <PageBackButton onPress={onBack} close={modal} />
                  {topRight}
                </View>
              </View>
              <PageTopDivider testID="auth-top-divider" scrolled={asideScroll.scrolled} />
            </>
          ) : null}
          {/* Keyboard-aware too: an aside can hold a field (Account's callsign card). */}
          <FormScroll
            testID="auth-aside-scroll"
            bottomOffset={bottomOffset}
            keyboardShouldPersistTaps="handled"
            onScroll={asideScroll.onScroll}
            scrollEventThrottle={asideScroll.scrollEventThrottle}
            contentContainerStyle={{
              flexGrow: 1,
              paddingTop: onBack ? 0 : insets.top + 20,
              paddingBottom: insets.bottom + 24,
              paddingLeft: Math.max(PAGE_LANDSCAPE_SIDE, insets.left + 24),
              paddingRight: 24,
            }}
            alwaysBounceVertical={false}
            showsVerticalScrollIndicator={false}>
            {showMark || !eyebrowText ? null : <View className={compact ? 'mt-4' : onBack ? 'mt-6' : 'mt-10'}>{eyebrowText}</View>}
            <Text
              accessibilityRole="header"
              className={`${showMark || !eyebrowText ? 'mt-6' : 'mt-2'} font-mono-bold text-text ${compact ? 'text-2xl leading-8' : 'text-[32px] leading-[40px]'}`}>
              {title}
            </Text>
            <View testID="auth-aside" className="mt-3 gap-3">
              {aside ?? <Subtitle>{subtitle}</Subtitle>}
            </View>
            <View className="min-h-6 flex-1" />
            {showMark ? <Mark /> : null}
            {showSmallMark ? <SmallMark /> : null}
          </FormScroll>
        </View>
        <FormScroll
          testID="auth-scroll"
          bottomOffset={bottomOffset}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: spread ? 'flex-start' : 'center',
            paddingTop: insets.top + 24,
            paddingBottom: insets.bottom + 24,
            paddingLeft: FORM_SIDE,
            paddingRight: Math.max(FORM_SIDE, insets.right + FORM_EDGE_BEYOND_SAFE_AREA),
          }}
          showsVerticalScrollIndicator={false}>
          <View testID="auth-form" className={`gap-5 ${spread ? 'flex-1' : ''}`}>
            {children}
            {aside ? null : footer}
          </View>
        </FormScroll>
      </View>
    );
  }

  return (
    <View testID="auth-portrait" className="flex-1 overflow-hidden bg-surface-sunken">
      <Backdrop width={width} height={height} />
      {/* RTAP centred across the page, the back chevron over it at the left: they stay put while the form scrolls under them. */}
      <PageTopBar
        testID="auth-top"
        onBack={onBack}
        close={modal}
        title={topTitle}
        right={topRight}
        style={{ paddingTop: insets.top + 12, paddingLeft: insets.left + PAGE_PORTRAIT_SIDE, paddingRight: insets.right + PAGE_PORTRAIT_SIDE }}
      />
      <PageTopDivider testID="auth-top-divider" scrolled={formScroll.scrolled} />
      <FormScroll
        testID="auth-scroll"
        bottomOffset={bottomOffset}
        keyboardShouldPersistTaps="handled"
        onScroll={formScroll.onScroll}
        scrollEventThrottle={formScroll.scrollEventThrottle}
        contentContainerStyle={{
          flexGrow: 1,
          paddingBottom: insets.bottom + 24,
          paddingLeft: insets.left + PAGE_PORTRAIT_SIDE,
          paddingRight: insets.right + PAGE_PORTRAIT_SIDE,
        }}
        showsVerticalScrollIndicator={false}>
        {eyebrowText ? <View className={compact ? 'mt-4' : 'mt-12'}>{eyebrowText}</View> : null}
        <Text accessibilityRole="header" className={`${eyebrowText ? 'mt-2' : 'mt-4'} font-mono-bold text-text ${compact ? 'text-[28px] leading-[34px]' : 'text-4xl leading-[44px]'}`}>
          {title}
        </Text>
        {subtitle != null ? (
          <View className="mt-3">
            <Subtitle>{subtitle}</Subtitle>
          </View>
        ) : null}
        <View testID="auth-form" className={`mt-9 gap-5 ${spread ? 'flex-1' : ''}`}>
          {children}
        </View>
        {footer ? (
          <>
            <View className="min-h-8 flex-1" />
            <View className="items-center">{footer}</View>
          </>
        ) : null}
      </FormScroll>
    </View>
  );
}

function Subtitle({ children }: { children: ReactNode }) {
  if (children == null) return null;
  return typeof children === 'string' ? <Text className="font-mono text-base leading-6 text-text-muted">{children}</Text> : <>{children}</>;
}

/** The mark's big RTAP is already large: past this text size it would overflow the left half. */
const MARK_MAX_SCALE = 1.2;

/** The welcome screen's RTAP block, as the design's landscape shows it: no logo, the initials of its name lit. */
function Mark() {
  const words = ['Realtime', 'Team', 'Awareness', 'Platform'];
  return (
    <View testID="auth-mark">
      <Text className="font-mono-bold text-sm tracking-[5px] text-accent">◆ TACTICAL MAPPING</Text>
      {/* One word that must not break: its text size is capped, and it shrinks to fit a narrow column. */}
      <Text
        testID="auth-mark-wordmark"
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={MARK_MAX_SCALE}
        style={{ fontSize: 56, lineHeight: 66 }}
        className="mt-1 font-mono-bold tracking-[6px] text-text">
        RTAP
      </Text>
      <Text testID="auth-mark-platform" className="font-mono-bold text-xs tracking-[3px] text-text-muted">
        {words.map((word, i) => (
          <Text key={word}>
            <Text className="text-text">{word[0].toUpperCase()}</Text>
            {word.slice(1).toUpperCase()}
            {i < words.length - 1 ? ' ' : ''}
          </Text>
        ))}
      </Text>
      <Text testID="auth-mark-promise" className="mt-4 font-mono-bold text-base text-text">
        {'Locate. Coordinate. '}
        <Text className="text-accent">Dominate.</Text>
      </Text>
    </View>
  );
}

const LOGO_MARK = require('../../../../assets/images/logo-mark.png');

/** The small RTAP mark at the foot of a landscape page that keeps its eyebrow (Terms and Privacy): logo and name, then the promise. */
function SmallMark() {
  return (
    <View testID="auth-mark-small" className="gap-1.5">
      <View className="flex-row items-center gap-2.5">
        <Image source={LOGO_MARK} accessibilityIgnoresInvertColors resizeMode="contain" style={{ width: 18, height: 20 }} />
        <Text maxFontSizeMultiplier={MARK_MAX_SCALE} className="font-mono-bold text-2xl tracking-[4px] text-text">
          RTAP
        </Text>
      </View>
      <Text className="font-mono-bold text-[13px] leading-5 text-text-muted">
        {'Locate. Coordinate. '}
        <Text className="text-accent">Dominate.</Text>
      </Text>
    </View>
  );
}

/** How many account screens are open (they stack): keyboard tracking stays off until the last one closes. */
let openOnIOS = 0;

/**
 * On iPhone, keyboard-controller's app-wide tracking is off while an account screen is open: it attaches to the focused
 * field, and with iOS's Passwords bar the keyboard blinked a moment after a password field was focused. The account
 * screens don't use it on iOS (FormScroll); the map's keyboard bar gets it back when they close.
 */
export function useNoKeyboardTrackingOnIOS() {
  const { setEnabled } = useKeyboardController();
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    openOnIOS += 1;
    setEnabled(false);
    return () => {
      openOnIOS -= 1;
      if (openOnIOS === 0) setEnabled(true);
    };
  }, [setEnabled]);
}

