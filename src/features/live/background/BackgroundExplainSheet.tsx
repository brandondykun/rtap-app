import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { Platform } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';
import { SheetConfirm } from '@/components/ui/SheetPoints';
import { useLocationSharing } from '@/stores/location-sharing';

import { BACKGROUND_EXPLAIN, backgroundExplainStep } from '../messages';
import { askForAlways } from './permission';

/**
 * A form sheet over the map (like Start with…), shown once on this device: why background sharing needs Always, before
 * the system asks (Android 11 and later: its Location permission page), and which choice to make there. Continue closes it and asks; Not now (or a
 * swipe) closes it. Either way it isn't shown again: sharing goes on while the map is open, and Team says how to allow
 * Always later.
 */
export function BackgroundExplainSheet() {
  const router = useRouter();
  const done = useRef(false);
  const close = (ask: boolean) => {
    if (done.current) return;
    done.current = true;
    useLocationSharing.getState().noteAskedForAlways();
    router.back();
    if (ask) void askForAlways();
  };
  return (
    <FormSheet testID="background-explain" title={BACKGROUND_EXPLAIN.title} onClose={() => close(false)}>
      <SheetConfirm
        points={[
          { icon: 'map-marker-account-outline', text: BACKGROUND_EXPLAIN.message },
          { icon: 'gesture-tap', text: backgroundExplainStep(Platform.OS) },
        ]}
        cancelLabel={BACKGROUND_EXPLAIN.cancel}
        confirm={{ label: BACKGROUND_EXPLAIN.confirm, tone: 'accent', onPress: () => close(true) }}
        onCancel={() => close(false)}
      />
    </FormSheet>
  );
}
