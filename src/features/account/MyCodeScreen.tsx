import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { formatPersonCode } from '@/features/sharing/codes';
import { MY_CODE_HEADING, MY_CODE_HINT } from '@/features/sharing/messages';
import { QrSheet } from '@/features/sharing/ui/QrSheet';
import { useAccount } from '@/stores/account';

/**
 * My code, a form sheet over Account opened like the mission code on Team (the QR button at the top right): your QR
 * code, your public ID, and what a teammate does with it. Signed out while it's open, it closes.
 */
export function MyCodeScreen() {
  const router = useRouter();
  const publicId = useAccount((s) => s.user?.public_id ?? null);
  useEffect(() => {
    if (!publicId) router.back();
  }, [publicId, router]);
  if (!publicId) return null;
  return (
    <QrSheet
      id="my-code"
      title="My code"
      value={formatPersonCode(publicId)}
      label={`My code, ${publicId}`}
      failedLabel="My code didn't load"
      owner={publicId}
      ownerIsId
      heading={MY_CODE_HEADING}
      hint={MY_CODE_HINT}
      onClose={() => router.back()}
    />
  );
}
