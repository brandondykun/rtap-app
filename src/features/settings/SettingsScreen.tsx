import { useRouter } from 'expo-router';
import { Platform, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FormScroll } from '@/components/ui/FormScroll';
import { Backdrop, PAGE_LANDSCAPE_SIDE, PAGE_LEFT_SHARE, PAGE_PORTRAIT_SIDE, PageTopBar, PageTopDivider } from '@/components/ui/PageChrome';
import { isLandscape } from '@/features/map/layout';
import { useScrolled } from '@/hooks/use-scrolled';

import { MapSettings, UnitsSettings, YouSettings } from './SettingsGroups';

/** Room between the pinned bar and the first group. */
const CONTENT_TOP = 8;
/** About's width: the groups don't stretch across a wide screen. */
const MAX_CONTENT_WIDTH = 720;
/** Each group pads its own sides by 16; the page pads the rest so they line up with the bar. */
const GROUP_INSET = 16;

/**
 * Settings, a full screen over the map (opened from the map menu; Back returns to the map), in the standard page frame.
 * Portrait: every group in one scroll: Units, Location, then the rest. Landscape: Units in the left column, which isn't
 * meant to scroll (it only can when very large text would otherwise cut a setting off), and Location then the rest on
 * the right.
 * Manual position → Change leaves for the map, where the Set manually box opens.
 */
export function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);
  const mainScroll = useScrolled();
  const sideScroll = useScrolled();
  const back = () => router.back();

  if (landscape) {
    const leftWidth = Math.round(width * PAGE_LEFT_SHARE);
    const leftSide = Math.max(PAGE_LANDSCAPE_SIDE, insets.left + 24);
    return (
      <View testID="settings-landscape" className="flex-1 flex-row bg-surface-sunken">
        <View className="overflow-hidden border-r border-border-subtle" style={{ width: leftWidth }}>
          <Backdrop width={leftWidth} height={height} />
          <PageTopBar
            testID="settings-top"
            title="SETTINGS"
            onBack={back}
            close
            style={{ paddingTop: insets.top + 20, paddingLeft: leftSide, paddingRight: 24, paddingBottom: 8 }}
          />
          <PageTopDivider testID="settings-top-divider" scrolled={sideScroll.scrolled} />
          <FormScroll
            testID="settings-side"
            keyboardShouldPersistTaps="handled"
            onScroll={sideScroll.onScroll}
            scrollEventThrottle={sideScroll.scrollEventThrottle}
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: CONTENT_TOP, paddingBottom: insets.bottom + 8, paddingLeft: leftSide - GROUP_INSET, paddingRight: 24 - GROUP_INSET }}>
            <UnitsSettings />
          </FormScroll>
        </View>
        <FormScroll
          testID="settings-scroll"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingTop: insets.top + 24,
            paddingBottom: insets.bottom + 24,
            paddingLeft: 24 - GROUP_INSET,
            paddingRight: Math.max(24, insets.right + 16) - GROUP_INSET,
          }}>
          <YouSettings onLeave={back} />
          <MapSettings />
        </FormScroll>
      </View>
    );
  }

  return (
    <View testID="settings-portrait" className="flex-1 overflow-hidden bg-surface-sunken">
      <Backdrop width={width} height={height} />
      {/* A modal on iOS starts below the status bar (as the callsign sheet does), so no top inset there. */}
      <PageTopBar
        testID="settings-top"
        title="SETTINGS"
        onBack={back}
        close
        style={{ paddingTop: (Platform.OS === 'android' ? insets.top : 0) + 12, paddingLeft: insets.left + PAGE_PORTRAIT_SIDE, paddingRight: insets.right + PAGE_PORTRAIT_SIDE }}
      />
      <PageTopDivider testID="settings-top-divider" scrolled={mainScroll.scrolled} />
      <FormScroll
        testID="settings-scroll"
        keyboardShouldPersistTaps="handled"
        onScroll={mainScroll.onScroll}
        scrollEventThrottle={mainScroll.scrollEventThrottle}
        contentContainerStyle={{
          paddingLeft: insets.left + PAGE_PORTRAIT_SIDE - GROUP_INSET,
          paddingRight: insets.right + PAGE_PORTRAIT_SIDE - GROUP_INSET,
          paddingTop: CONTENT_TOP,
          paddingBottom: insets.bottom + 24,
        }}>
        <View className="w-full self-center" style={{ maxWidth: MAX_CONTENT_WIDTH }}>
          <UnitsSettings />
          <YouSettings onLeave={back} />
          <MapSettings />
        </View>
      </FormScroll>
    </View>
  );
}
