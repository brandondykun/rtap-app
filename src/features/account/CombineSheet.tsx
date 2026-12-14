import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { FormSheet } from '@/components/ui/FormSheet';
import { SheetConfirm } from '@/components/ui/SheetPoints';

import { answerCombine } from './combine-ask';
import { COMBINE_CONFIRM, COMBINE_TITLE, combineMessage } from './combine-missions';

/**
 * At sign-in, the first account on a device with missions: whether they join the account. Cancel beside Add and sign
 * in, and no ✕; closed any other way (a swipe, the back button), it's Cancel.
 */
export function CombineSheet({ count, email }: { count: number; email: string }) {
  const router = useRouter();
  const answer = (yes: boolean) => {
    router.back();
    answerCombine(yes);
  };
  // Gone without an answer: no.
  useEffect(() => () => answerCombine(false), []);
  return (
    <FormSheet testID="combine" title={COMBINE_TITLE} onClose={() => answer(false)}>
      <SheetConfirm
        message={combineMessage(count, email)}
        confirm={{ label: COMBINE_CONFIRM, tone: 'accent', onPress: () => answer(true) }}
        onCancel={() => answer(false)}
      />
    </FormSheet>
  );
}
