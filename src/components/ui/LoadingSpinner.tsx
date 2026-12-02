import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

/** How long a load runs before the spinner shows: a quicker one never flashes it. */
export const SPINNER_DELAY_MS = 200;

/**
 * While something loads (the missions, a mission's map, a menu): a muted spinner, centred in the space given (`fill`:
 * all of it; else a padded block). Nothing for the first moment, so a fast load shows no spinner at all.
 */
export function LoadingSpinner({ testID = 'loading-spinner', label = 'Loading', fill = false }: { testID?: string; label?: string; fill?: boolean }) {
  const { colors } = useTheme();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SPINNER_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View testID={testID} className={`items-center justify-center ${fill ? 'flex-1' : 'py-10'}`}>
      {shown ? <ActivityIndicator accessibilityLabel={label} color={colors['text-muted']} /> : null}
    </View>
  );
}
