import { Text, View } from 'react-native';

import { formatPersonCode } from '@/features/sharing/codes';
import { QrCode } from '@/features/sharing/ui/QrCode';

/** My code: the user's QR code, for a teammate to scan and invite them, with the typed ID beneath it. */
export function MyCodeCard({ publicId }: { publicId: string }) {
  return (
    <View testID="my-code-card" className="items-center gap-3 rounded-2xl border border-border bg-surface-sunken p-4">
      <Text className="self-start font-mono-bold text-xs tracking-[2px] text-text-muted">MY CODE</Text>
      <QrCode testID="my-code-qr" value={formatPersonCode(publicId)} size={180} label={`My code, ${publicId}`} />
      <Text className="font-mono-bold text-base text-text">{publicId}</Text>
      <Text className="text-center font-mono text-sm text-text-muted">A teammate scans this, or types your ID, to invite you to a mission.</Text>
    </View>
  );
}
