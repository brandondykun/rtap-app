import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';

import { FormSheet } from '@/components/ui/FormSheet';

import { STOP_LOCATIONS } from './messages';

/** Learn more on Team: what the owner's Stop everyone's location sharing does, for the owner about to use it. */
export function StopHelpSheet() {
  const router = useRouter();
  return (
    <FormSheet testID="stop-help" title={STOP_LOCATIONS.help.title} onClose={() => router.back()} closeButton>
      <View className="pb-2">
        <Text className="text-base text-text-body">{STOP_LOCATIONS.help.body}</Text>
      </View>
    </FormSheet>
  );
}
