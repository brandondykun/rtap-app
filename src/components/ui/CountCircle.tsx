import { Text, View } from 'react-native';

/**
 * The amber circle with a count in it: join requests waiting, the same on the Team menu's Manage team button and the
 * Team screen's Requests heading, so the eye follows it from one to the other. Its holder (a button, or the heading grouped with it) says what it counts.
 */
export function CountCircle({ value, testID }: { value: number; testID?: string }) {
  return (
    <View testID={testID} className="h-5 min-w-5 items-center justify-center rounded-full border border-surface bg-accent px-1">
      <Text className="text-xs font-bold text-on-accent">{value}</Text>
    </View>
  );
}
