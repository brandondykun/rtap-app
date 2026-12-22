import { useMemo, type ReactNode } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/Icon';
import { isLandscape } from '@/features/map/layout';
import { useTheme } from '@/theme/ThemeProvider';

// A swipe down the sheet's top strip closes it: far enough, or fast enough.
const DISMISS_DISTANCE = 48;
const DISMISS_VELOCITY = 600;
// The ✕'s width (h-11 w-11).
const CLOSE_SIZE = 44;
// Around the content, inside the sheet: the title row (with its ✕), the gap under it, and the bottom padding.
const TITLE_ROW = 44;
const GAP = 16;
const BOTTOM = 32;

/**
 * The inside of the app's form sheet: a route shown with `presentation: 'formSheet'` and `fitToContents` (see the
 * root layout), like New mission. Its title, then the content. iOS draws the sheet,
 * its grabber and its drag, and keeps it on the keyboard; Android's sheet needs the grabber, the swipe and the corners.
 */
export function FormSheet({
  testID,
  title,
  onClose,
  closeButton = false,
  scroll = false,
  header,
  children,
}: {
  testID?: string;
  title: string;
  onClose: () => void;
  /**
   * A ✕ beside the title, only for a sheet with no Cancel (or Not now) of its own: the ⋯ rows, the menu, the mission
   * code, and forms whose Cancel the keyboard can cover. iPhone landscape shows a sheet full screen, where the swipe
   * down isn't there to close it.
   */
  closeButton?: boolean;
  /**
   * Rows that can run taller than the screen (iPhone and Android landscape, a long list): under the title they scroll,
   * held to the room the screen leaves, so every row can be reached. The title and ✕ stay put.
   */
  scroll?: boolean;
  /** In place of the title's text, beside the ✕ (a mission's picture, name and state); it names itself as the header. */
  header?: ReactNode;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  // The sheet spans the screen width in landscape: keep the content clear of the notch side.
  const insets = useSafeAreaInsets();
  // Android's sheet runs under the navigation bar, has no native grabber, and needs the sheet's corner radius.
  const android = Platform.OS === 'android';
  // Android landscape: the keyboard takes most of the screen, so less room above the title lifts the fields clear of it.
  // The grabber still clears the title.
  const { width, height } = useWindowDimensions();
  const top = android && isLandscape(width, height) ? 'pt-6' : 'pt-10';
  const topPadding = top === 'pt-6' ? 24 : 40;
  // Scrolling, the rows run to the bottom of the screen: the bottom padding (and the home bar's room) is inside the
  // scroll, after the last row, not under it where it would cut the rows off short of the edge.
  const room = height - insets.top - topPadding - TITLE_ROW - GAP;
  // The home bar's room: Android's sheet runs under it; iOS's does too in landscape, where it shows full screen.
  const homeBar = android || isLandscape(width, height) ? insets.bottom : 0;
  const bottomPadding = scroll ? 0 : (android ? insets.bottom : 0) + BOTTOM;
  // Android's sheet doesn't follow a drag on its content, so its top strip closes it on a downward swipe instead.
  const dismissSwipe = useMemo(
    () =>
      Gesture.Pan()
        .withTestId('sheet-dismiss-swipe')
        .activeOffsetY(12)
        .failOffsetY(-12)
        .runOnJS(true)
        .onEnd((e) => {
          if (e.translationY > DISMISS_DISTANCE || e.velocityY > DISMISS_VELOCITY) onClose();
        }),
    [onClose],
  );
  return (
    <View
      testID={testID}
      collapsable={false}
      // A tap on the sheet that no field or button takes (its title, a note, between the fields) closes the keyboard.
      onStartShouldSetResponder={() => true}
      onResponderRelease={() => Keyboard.dismiss()}
      className={`gap-4 bg-surface ${top} ${android ? 'rounded-t-[28px]' : ''}`}
      style={{ paddingLeft: insets.left + 16, paddingRight: insets.right + 16, paddingBottom: bottomPadding }}>
      {/* A sentence-case title, large enough to stand out over the sheet's points or rows. */}
      <View className={`flex-row items-center gap-3 ${closeButton ? 'min-h-11' : ''}`}>
        {header ? (
          <View className="flex-1">{header}</View>
        ) : (
          <Text testID="form-sheet-title" accessibilityRole="header" className="flex-1 text-xl font-bold text-text">
            {title}
          </Text>
        )}
        {closeButton ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            hitSlop={8}
            className="h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface-raised active:opacity-60">
            <Icon name="close" size={22} color={colors.text} />
          </Pressable>
        ) : null}
      </View>
      {android ? (
        <>
          <View testID="sheet-grabber" pointerEvents="none" className="absolute left-0 right-0 top-0 items-center pt-3">
            <View className="h-1 w-8 rounded-full bg-text-muted opacity-40" />
          </View>
          {/* Over the grabber and the title row; after the title so it takes the touches. It stops short of the ✕,
              which it would otherwise cover and take the taps of. */}
          <GestureDetector gesture={dismissSwipe}>
            <View
              testID="sheet-dismiss-strip"
              className="absolute left-0 top-0 h-16"
              style={{ right: closeButton ? insets.right + 16 + CLOSE_SIZE : 0 }}
            />
          </GestureDetector>
        </>
      ) : null}
      {scroll ? (
        // In a View that is never flattened: iOS's sheet (react-native-screens) takes a scroll view among its direct
        // children for its own and stretches it over the whole sheet, covering the title and losing the side padding.
        <View collapsable={false} style={{ maxHeight: Math.max(room, 120) }}>
          <ScrollView
            testID={testID ? `${testID}-scroll` : undefined}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ gap: GAP, paddingBottom: homeBar + BOTTOM }}
            keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      ) : (
        children
      )}
    </View>
  );
}
