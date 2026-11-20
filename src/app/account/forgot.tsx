import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

/** A placeholder until the Forgot password screen is built. */
export default function ForgotRoute() {
  const router = useRouter();
  return (
    <View className="flex-1 items-center justify-center gap-4 bg-surface-sunken p-8">
      <Text className="font-mono-bold text-2xl text-text">Forgot password</Text>
      <Pressable accessibilityRole="button" onPress={() => router.back()} className="active:opacity-60 rounded-2xl border border-border px-5 py-3">
        <Text className="font-mono-bold text-sm tracking-[2px] text-text">BACK</Text>
      </Pressable>
    </View>
  );
}
