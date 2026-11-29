import { Linking, Pressable, Text, View } from 'react-native';

import { MenuButton } from '@/components/menu/MenuButton';
import { MenuGroup } from '@/components/menu/MenuGroup';
import { MenuSection } from '@/components/menu/MenuSection';
import { MenuSegmented } from '@/components/menu/MenuSegmented';
import { MenuToggle } from '@/components/menu/MenuToggle';
import { Icon } from '@/components/ui/Icon';
import { LIVE_SWITCH_HINT, LIVE_SWITCH_LABEL } from '@/features/live/messages';
import { formatCoordinate } from '@/features/map/interaction/readout';
import { useAccount } from '@/stores/account';
import { useManualEntry } from '@/stores/manual-entry';
import { useMyLocation, type PositionSource } from '@/stores/my-location';
import { usePresence } from '@/stores/presence';
import { useSettings } from '@/stores/settings';
import { useTheme } from '@/theme/ThemeProvider';

const useLocationOff = () => usePresence((s) => s.locationStatus === 'denied' || s.locationStatus === 'unavailable');

/** Top of Settings while location is denied or unavailable: says so and links to the phone's settings for RTAP. */
export function LocationOffNotice() {
  const off = useLocationOff();
  const { colors } = useTheme();
  if (!off) return null;
  return (
    <View testID="location-off-notice" className="mx-4 mb-4 flex-row items-center gap-3 rounded-xl border border-danger px-3 py-3">
      <Icon name="map-marker-off-outline" size={18} color={colors.danger} />
      <Text className="flex-1 text-sm text-text">Location is off. Your GPS position is hidden until you turn it on.</Text>
      <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} hitSlop={8} className="active:opacity-60">
        <Text className="font-semibold text-accent">Open Settings</Text>
      </Pressable>
    </View>
  );
}

/**
 * Where "me" comes from: GPS (greyed out while location is off) or a position set by hand. Switching to GPS clears the
 * manual position. Set / Change close Settings and open the Set manually box on the map. Development builds add Fake
 * GPS under it, for store screenshots.
 */
/** `onLeave` closes what Settings is shown in, so the Set manually box opens on the map. */
export function LocationSettingsGroup({ onLeave }: { onLeave?: () => void }) {
  const off = useLocationOff();
  const source = useMyLocation((s) => s.source);
  const manual = useMyLocation((s) => s.manual);
  const coordinateFormat = useSettings((s) => s.coordinateFormat);
  const devFakeGps = useMyLocation((s) => s.devFakeGps);
  const liveAvailable = useAccount((s) => s.user?.live_locations === true);
  const shareLocation = useSettings((s) => s.shareLocation);
  const setShareLocation = useSettings((s) => s.setShareLocation);

  const change = (next: PositionSource) => {
    if (next === source) return;
    if (next === 'gps') useMyLocation.getState().switchToGps();
    else useMyLocation.getState().switchToManual();
  };
  const edit = () => {
    onLeave?.();
    useManualEntry.getState().open('settings', manual);
  };

  return (
    <MenuGroup title="Location" icon="crosshairs-gps">
      <MenuSection label="Use my position from">
        <MenuSegmented<PositionSource>
          options={[
            { value: 'gps', label: 'GPS', disabled: off },
            { value: 'manual', label: 'Manual' },
          ]}
          value={source}
          onChange={change}
        />
      </MenuSection>
      {source === 'manual' ? (
        <MenuSection label="Manual position">
          <View className="flex-row items-center gap-3">
            {/* Your own grid: in the friendly blue, like ME. */}
            <Text className={`flex-1 ${manual ? 'font-mono-bold text-base text-friendly' : 'text-base text-text-muted'}`}>
              {manual ? formatCoordinate(manual, coordinateFormat) : 'Not set'}
            </Text>
            <MenuButton compact label={manual ? 'Change' : 'Set'} icon={manual ? 'pencil-outline' : 'crosshairs-gps'} onPress={edit} />
          </View>
        </MenuSection>
      ) : null}
      {liveAvailable ? (
        <MenuSection label="Team">
          <MenuToggle label={LIVE_SWITCH_LABEL} value={shareLocation} onValueChange={setShareLocation} />
          <Text className="text-xs text-text-muted">{LIVE_SWITCH_HINT}</Text>
        </MenuSection>
      ) : null}
      {__DEV__ && source === 'manual' ? (
        <MenuSection label="Development">
          <MenuToggle label="Fake GPS (dev)" value={devFakeGps} onValueChange={(on) => useMyLocation.getState().setDevFakeGps(on)} />
        </MenuSection>
      ) : null}
    </MenuGroup>
  );
}
