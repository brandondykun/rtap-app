import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';
import { SheetPoints } from '@/components/ui/SheetPoints';

import { STOP_LOCATIONS } from './messages';

/** Learn more on Team: what the owner's Stop everyone's location sharing does, and when not to use it. */
export function StopHelpSheet() {
  const router = useRouter();
  return (
    <FormSheet testID="stop-help" title={STOP_LOCATIONS.help.title} onClose={() => router.back()} closeButton>
      <View className="pb-2">
        <SheetPoints points={STOP_LOCATIONS.help.points} />
      </View>
    </FormSheet>
  );
}
