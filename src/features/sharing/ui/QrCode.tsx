import QRCode from 'react-native-qrcode-svg';
import { View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

/**
 * A QR code a phone's camera reads: dark on light with its quiet zone, whatever the theme (dark modules on a dark panel
 * scan badly). `label` is what a screen reader says for it. It doesn't clip to its corners (see QrSheet's tile): a new
 * code (Reset) would then never be painted on Android.
 */
export function QrCode({ value, size = 160, label, testID }: { value: string; size?: number; label: string; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} accessible accessibilityRole="image" accessibilityLabel={label} className="rounded-lg bg-qr-background">
      <QRCode value={value} size={size} color={colors['qr-module']} backgroundColor={colors['qr-background']} quietZone={8} ecl="M" />
    </View>
  );
}
