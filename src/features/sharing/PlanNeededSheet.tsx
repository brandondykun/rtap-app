import { useNavigation, useRouter } from 'expo-router';
import { useRef } from 'react';
import { FormSheet } from '@/components/ui/FormSheet';
import { SheetConfirm } from '@/components/ui/SheetPoints';

import { SUBSCRIBE_TO_SHARE } from './messages';

/**
 * A form sheet (like New mission) for Start sharing with no subscription or Op Pass, from Team or Missions: what's
 * needed, as points, Not now, and See plans, which opens Plans in the sheet's place (it comes back and starts sharing once bought).
 */
export function PlanNeededSheet({ missionId, name }: { missionId: string; name: string }) {
  const router = useRouter();
  const navigation = useNavigation();
  const leaving = useRef(false);
  const close = () => {
    if (leaving.current) return;
    leaving.current = true;
    router.back();
  };
  // Plans in the sheet's place: the sheet goes without its slide, so the page comes up over what was under it.
  const seePlans = () => {
    if (leaving.current) return;
    leaving.current = true;
    navigation.setOptions({ animation: 'none' });
    requestAnimationFrame(() => {
      router.back();
      router.push({ pathname: '/plans', params: { start: missionId } });
    });
  };
  return (
    <FormSheet testID="plan-needed-sheet" title={SUBSCRIBE_TO_SHARE.title} onClose={close}>
      <SheetConfirm
        points={SUBSCRIBE_TO_SHARE.points(name)}
        cancelLabel={SUBSCRIBE_TO_SHARE.cancel}
        confirm={{ label: SUBSCRIBE_TO_SHARE.confirm, tone: 'accent', onPress: seePlans, arrow: true }}
        onCancel={close}
      />
    </FormSheet>
  );
}
