import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { PanelFrame } from '@/components/menu/panel-geometry';
import { LocationBanner } from '@/features/location/LocationBanner';
import { ViewOnlyBanner } from '@/features/sharing/ui/ViewOnlyBanner';
import { useToolbarHeight } from '@/features/toolbar/use-toolbar-height';
import { useMenu } from '@/stores/menu';
import { useQuickPlot } from '@/stores/quick-plot';

import { bannerTop, CONTROL_SIZE, EDGE, GAP, topLeftStackTop } from '../layout';

/**
 * The location-off notice under the Mapbox logo row; a left drawer pushes it right, like the logo. `viewOnlyMissionId`:
 * the open mission is a shared one the user can only look at, so its banner (with Make a copy) leads the stack.
 */
export function MapTopLeft({ panel, viewOnlyMissionId = null }: { panel: PanelFrame | null; viewOnlyMissionId?: string | null }) {
  const insets = useSafeAreaInsets();
  const drawer = panel?.side === 'left' ? panel.size : 0;
  const toolbar = useToolbarHeight();
  const top = topLeftStackTop(toolbar);
  // The quick plot entry card sits where the notice would; the notice would cover its fields.
  const plotEntryOpen = useQuickPlot((s) => s.entryOpen);
  // Minimized in portrait the panel still reports its reopen bar, but the menu is out of the way.
  const minimized = useMenu((s) => s.panelMinimized);
  const panelOpen = panel !== null && !minimized;
  const bannerOffset = Math.max(0, bannerTop(toolbar) - top);
  return (
    <View
      testID="map-top-left"
      pointerEvents="box-none"
      className="absolute gap-2"
      style={{
        top: insets.top + top,
        left: Math.max(insets.left, drawer) + EDGE,
        right: insets.right + EDGE + CONTROL_SIZE + GAP,
      }}>
      {/* Below the logo row, itself under the toolbar. The view-only banner stays while a panel is open: it says why
          the item's Edit is off. The location notice hides then. */}
      {viewOnlyMissionId && !plotEntryOpen ? (
        <View pointerEvents="box-none" style={{ marginTop: bannerOffset }}>
          <ViewOnlyBanner missionId={viewOnlyMissionId} />
        </View>
      ) : null}
      {panelOpen || plotEntryOpen ? null : <LocationBanner marginTop={viewOnlyMissionId ? 0 : bannerOffset} />}
    </View>
  );
}
