import { Canvas, Path } from '@shopify/react-native-skia';
import { useEffect, useMemo, type ComponentProps, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { KeyboardAwareScrollView, useKeyboardController } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/Icon';
import { useScrolled } from '@/hooks/use-scrolled';
import { contourPaths, gridLines } from '@/features/landing/landing-art';
import { isLandscape } from '@/features/map/layout';
import { useTheme } from '@/theme/ThemeProvider';

type Props = {
  /** The amber line over the title in portrait ("Welcome back"), written in capitals after a ◆. */
  eyebrow: string;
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
  /**
   * `warning` (Restore, pending deletion): the eyebrow in red, shown in landscape too (over the title), and no RTAP mark
   * there, so the warning stands alone.
   */
  tone?: 'default' | 'warning';
  /**
   * Landscape: false leaves out the RTAP mark, so the aside has the left half (Account's callsign card), and shows the
   * eyebrow over the title instead, as a warning does.
   */
  mark?: boolean;
  /** The form: fields, buttons, errors. */
  children: ReactNode;
  /** Portrait: pinned low, centred ("New to RTAP? Create account"). Landscape: under the form, unless there is an aside. */
  footer?: ReactNode;
};

/** The design's sides: the page in portrait; in landscape, the left half's and the form's. */
const PORTRAIT_SIDE = 16;
const LANDSCAPE_SIDE = 56;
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
export function AuthScreen({ eyebrow, title, subtitle, aside, onBack, tone = 'default', mark = true, children, footer }: Props) {
  useNoKeyboardTrackingOnIOS();
  const { width, height, fontScale } = useWindowDimensions();
  const warning = tone === 'warning';
  const eyebrowText = (
    <Text className={`font-mono-bold text-sm tracking-[5px] ${warning ? 'text-danger' : 'text-accent'}`}>{`◆ ${eyebrow.toUpperCase()}`}</Text>
  );
  const insets = useSafeAreaInsets();
  const landscape = isLandscape(width, height);
  const bottomOffset = Math.round(BUTTON_HEIGHT * Math.min(fontScale, 2)) + BUTTON_GAP;
  const formScroll = useScrolled();
  const asideScroll = useScrolled();

  if (landscape) {
    // Without the mark (whose own eyebrow heads it), the screen's eyebrow heads the title.
    const showMark = mark && !warning;
    const leftWidth = Math.round(width * 0.49);
    return (
      <View testID="auth-landscape" className="flex-1 flex-row bg-surface-sunken">
        <View className="overflow-hidden border-r border-border-subtle" style={{ width: leftWidth }}>
          <Backdrop width={leftWidth} height={height} />
          {/* Back stays put at the top of the column; the rest scrolls under it. */}
          {onBack ? (
            <>
              <View testID="auth-top" style={{ paddingTop: insets.top + 20, paddingLeft: Math.max(LANDSCAPE_SIDE, insets.left + 24), paddingRight: 24 }}>
                <BackButton onPress={onBack} />
              </View>
              <TopDivider scrolled={asideScroll.scrolled} />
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
              paddingLeft: Math.max(LANDSCAPE_SIDE, insets.left + 24),
              paddingRight: 24,
            }}
            alwaysBounceVertical={false}
            showsVerticalScrollIndicator={false}>
            {showMark ? null : <View className={onBack ? 'mt-6' : 'mt-10'}>{eyebrowText}</View>}
            <Text accessibilityRole="header" className={`${showMark ? 'mt-6' : 'mt-2'} font-mono-bold text-[32px] leading-[40px] text-text`}>
              {title}
            </Text>
            <View testID="auth-aside" className="mt-3 gap-3">
              {aside ?? <Subtitle>{subtitle}</Subtitle>}
            </View>
            <View className="min-h-6 flex-1" />
            {showMark ? <Mark /> : null}
          </FormScroll>
        </View>
        <FormScroll
          testID="auth-scroll"
          bottomOffset={bottomOffset}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            paddingTop: insets.top + 24,
            paddingBottom: insets.bottom + 24,
            paddingLeft: FORM_SIDE,
            paddingRight: Math.max(FORM_SIDE, insets.right + FORM_EDGE_BEYOND_SAFE_AREA),
          }}
          showsVerticalScrollIndicator={false}>
          <View testID="auth-form" className="gap-5">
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
      <View testID="auth-top" style={{ paddingTop: insets.top + 12, paddingLeft: insets.left + PORTRAIT_SIDE, paddingRight: insets.right + PORTRAIT_SIDE }}>
        <View className="min-h-11 justify-center">
          <Text className="text-center font-mono-bold text-base tracking-[6px] text-text-muted">RTAP</Text>
          {onBack ? (
            <View className="absolute left-0">
              <BackButton onPress={onBack} />
            </View>
          ) : null}
        </View>
      </View>
      <TopDivider scrolled={formScroll.scrolled} />
      <FormScroll
        testID="auth-scroll"
        bottomOffset={bottomOffset}
        keyboardShouldPersistTaps="handled"
        onScroll={formScroll.onScroll}
        scrollEventThrottle={formScroll.scrollEventThrottle}
        contentContainerStyle={{
          flexGrow: 1,
          paddingBottom: insets.bottom + 24,
          paddingLeft: insets.left + PORTRAIT_SIDE,
          paddingRight: insets.right + PORTRAIT_SIDE,
        }}
        showsVerticalScrollIndicator={false}>
        <View className="mt-12">{eyebrowText}</View>
        <Text accessibilityRole="header" className="mt-2 font-mono-bold text-4xl leading-[44px] text-text">
          {title}
        </Text>
        {subtitle != null ? (
          <View className="mt-3">
            <Subtitle>{subtitle}</Subtitle>
          </View>
        ) : null}
        <View testID="auth-form" className="mt-9 gap-5">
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

/** Under a pinned top: a faint line once the content has scrolled under it, as native headers show. */
function TopDivider({ scrolled }: { scrolled: boolean }) {
  return <View testID="auth-top-divider" className={`h-px ${scrolled ? 'bg-border-subtle' : 'bg-transparent'}`} />;
}

function BackButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onPress} hitSlop={12} className="active:opacity-60 h-11 w-11 justify-center">
      <Icon name="chevron-left" size={32} color={colors.text} />
    </Pressable>
  );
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

/** How many account screens are open (they stack): keyboard tracking stays off until the last one closes. */
let openOnIOS = 0;

/**
 * On iPhone, keyboard-controller's app-wide tracking is off while an account screen is open: it attaches to the focused
 * field, and with iOS's Passwords bar the keyboard blinked a moment after a password field was focused. The account
 * screens don't use it on iOS (FormScroll); the map's keyboard bar gets it back when they close.
 */
function useNoKeyboardTrackingOnIOS() {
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

/**
 * The account screens' scroll view, keeping a focused field above the keyboard. iOS uses React Native's own ScrollView,
 * which adjusts inside UIKit's keyboard animation: iOS's Passwords bar over the keyboard sends extra keyboard-frame
 * changes a moment after a field is focused, and with keyboard-controller's view the keyboard blinked then on every
 * password field (other apps, on UIKit's handling, don't). Android keeps keyboard-controller's view, which keeps the button under the field in view too.
 */
function FormScroll({ bottomOffset, ...props }: ComponentProps<typeof KeyboardAwareScrollView>) {
  if (Platform.OS === 'ios') return <ScrollView automaticallyAdjustKeyboardInsets {...props} />;
  return <KeyboardAwareScrollView bottomOffset={bottomOffset} {...props} />;
}

/** The backdrop's lines: fainter than the welcome screen's (0.08 grid, 0.14 contours) so they sit behind a form. */
const GRID_OPACITY = 0.05;
const CONTOUR_OPACITY = 0.08;

/** The welcome screen's background, still: amber contours over a grid. */
/** The account screens' topographic backdrop (faint grid and amber contours), filling `width` × `height` behind the content. */
export function Backdrop({ width, height }: { width: number; height: number }) {
  const { colors } = useTheme();
  const contours = useMemo(() => contourPaths(width, height), [width, height]);
  const grid = useMemo(() => gridLines(width, height), [width, height]);
  const fill = { position: 'absolute' as const, top: 0, left: 0, width, height };
  return (
    <>
      <View testID="auth-grid" pointerEvents="none" style={fill}>
        <Canvas style={{ width, height }}>
          <Path path={grid.path} style="stroke" strokeWidth={1} color={colors.text} opacity={GRID_OPACITY} />
        </Canvas>
      </View>
      <View testID="auth-contours" pointerEvents="none" style={fill}>
        <Canvas style={{ width, height }}>
          {contours.map((d) => (
            <Path key={d} path={d} style="stroke" strokeWidth={1} color={colors.accent} opacity={CONTOUR_OPACITY} />
          ))}
        </Canvas>
      </View>
    </>
  );
}
