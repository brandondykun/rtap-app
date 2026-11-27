import { useMemo, type ReactNode } from 'react';
import { Platform, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// A swipe down the sheet's top strip closes it: far enough, or fast enough.
const DISMISS_DISTANCE = 48;
const DISMISS_VELOCITY = 600;

/**
 * The inside of the app's form sheet: a route shown with `presentation: 'formSheet'` and `fitToContents` (see the
 * root layout), like New mission. The title in the map menus' header style, then the content. iOS draws the sheet,
 * its grabber and its drag, and keeps it on the keyboard; Android's sheet needs the grabber, the swipe and the corners.
 */
export function FormSheet({ testID, title, onClose, children }: { testID?: string; title: string; onClose: () => void; children: ReactNode }) {
  // The sheet spans the screen width in landscape: keep the content clear of the notch side.
  const insets = useSafeAreaInsets();
  // Android's sheet runs under the navigation bar, has no native grabber, and needs the sheet's corner radius.
  const android = Platform.OS === 'android';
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
      className={`gap-4 bg-surface pt-10 ${android ? 'rounded-t-[28px]' : ''}`}
      style={{ paddingLeft: insets.left + 16, paddingRight: insets.right + 16, paddingBottom: (android ? insets.bottom : 0) + 32 }}>
      {/* Same title style as the map menus' headers. */}
      <Text accessibilityRole="header" className="text-base font-bold uppercase tracking-widest text-text">
        {title}
      </Text>
      {android ? (
        // Over the grabber and the title row; after the title so it takes the touches.
        <GestureDetector gesture={dismissSwipe}>
          <View testID="sheet-grabber" className="absolute left-0 right-0 top-0 h-16 items-center pt-3">
            <View className="h-1 w-8 rounded-full bg-text-muted opacity-40" />
          </View>
        </GestureDetector>
      ) : null}
      {children}
    </View>
  );
}
