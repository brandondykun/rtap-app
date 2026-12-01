import { Canvas, Path } from '@shopify/react-native-skia';
import { useMemo, type ReactNode } from 'react';
import { Pressable, Text, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/ui/Icon';
import { contourPaths, gridLines } from '@/features/landing/landing-art';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * The app's standard page chrome, for every full screen that isn't the map (the account screens, Team): a topographic
 * backdrop, a back chevron with RTAP across the top in portrait, the amber ◆ eyebrow over a mono title, and a faint line
 * under the pinned top once the content scrolls under it. Landscape puts the title in a left column (49% of the width).
 */

/** The page's sides: portrait; and landscape's left column (at least this, or the safe area and 24). */
export const PAGE_PORTRAIT_SIDE = 16;
export const PAGE_LANDSCAPE_SIDE = 56;
/** Landscape: the left column's share of the width. */
export const PAGE_LEFT_SHARE = 0.49;

/** Back's chevron, or a ✕ labelled Close on a page shown as a modal. */
export function PageBackButton({ onPress, close = false }: { onPress: () => void; close?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={close ? 'Close' : 'Back'} onPress={onPress} hitSlop={12} className="active:opacity-60 h-11 w-11 justify-center">
      <Icon name={close ? 'close' : 'chevron-left'} size={close ? 28 : 32} color={colors.text} />
    </Pressable>
  );
}

/**
 * The pinned top: the page's name (RTAP on the account screens) centred, the back chevron at the left, and an action
 * at the right when the page has one (Team's mission code). Portrait spans the page; landscape, the left column.
 */
export function PageTopBar({
  onBack,
  close = false,
  title = 'RTAP',
  right,
  testID = 'page-top',
  style,
}: {
  onBack?: () => void;
  /** The left button is a ✕ (Close) instead of Back: the page is shown as a modal. */
  close?: boolean;
  title?: string;
  right?: ReactNode;
  testID?: string;
  /** Replaces the portrait padding (landscape's left column sets its own). */
  style?: ViewStyle;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      testID={testID}
      style={style ?? { paddingTop: insets.top + 12, paddingLeft: insets.left + PAGE_PORTRAIT_SIDE, paddingRight: insets.right + PAGE_PORTRAIT_SIDE }}>
      <View className="min-h-11 justify-center">
        <Text accessibilityRole={title === 'RTAP' ? undefined : 'header'} className="text-center font-mono-bold text-base uppercase tracking-[6px] text-text-muted">
          {title}
        </Text>
        {onBack ? (
          <View className="absolute left-0">
            <PageBackButton onPress={onBack} close={close} />
          </View>
        ) : null}
        {right ? <View className="absolute right-0">{right}</View> : null}
      </View>
    </View>
  );
}

/** A plain icon button for the top bar's right, sized like Back. */
export function PageTopButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={12} className="active:opacity-60 h-11 w-11 items-end justify-center">
      <Icon name={icon} size={28} color={colors.text} />
    </Pressable>
  );
}

/** Under a pinned top: a faint line once the content has scrolled under it, as native headers show. */
export function PageTopDivider({ scrolled, testID = 'page-top-divider' }: { scrolled: boolean; testID?: string }) {
  return <View testID={testID} className={`h-px ${scrolled ? 'bg-border-subtle' : 'bg-transparent'}`} />;
}

/** The amber line over a page's title, in capitals after a ◆ (red for a warning). */
export function PageEyebrow({ text, warning = false }: { text: string; warning?: boolean }) {
  return <Text className={`font-mono-bold text-sm tracking-[5px] ${warning ? 'text-danger' : 'text-accent'}`}>{`◆ ${text.toUpperCase()}`}</Text>;
}

/** The backdrop's lines: fainter than the welcome screen's (0.08 grid, 0.14 contours) so they sit behind a form. */
const GRID_OPACITY = 0.05;
const CONTOUR_OPACITY = 0.08;

/** The pages' topographic backdrop (faint grid and amber contours), filling `width` × `height` behind the content. */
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
