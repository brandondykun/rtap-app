import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { AuthScreen } from '@/features/account/ui/AuthScreen';

import { StepList } from './StepList';
import { HELP_SECTIONS, HELP_TITLE, HOST_STEPS, HOST_TITLE, JOIN_TEXT, JOIN_TITLE } from './steps';

/** A group of Help: an amber label in the account screens' style, then its contents. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3">
      <Text accessibilityRole="header" className="font-mono-bold text-xs tracking-[3px] text-accent">
        {title.toUpperCase()}
      </Text>
      {children}
    </View>
  );
}

/**
 * How RTAP works, from the app menu: the same steps as the empty Missions screen (host a mission in three steps, or join
 * one free), then plans and Op Passes, when sharing stops, and missions kept on this device.
 */
export function HelpScreen() {
  const router = useRouter();
  return (
    <AuthScreen eyebrow="Help" title={HELP_TITLE} subtitle="Map with your team in three steps. Only the host pays." onBack={() => router.back()}>
      <View testID="help" className="gap-8">
        <Section title={HOST_TITLE}>
          <StepList steps={HOST_STEPS} />
        </Section>
        <Section title={JOIN_TITLE}>
          <Text className="text-base leading-6 text-text-body">{JOIN_TEXT}</Text>
        </Section>
        {HELP_SECTIONS.map((section) => (
          <Section key={section.title} title={section.title}>
            <Text className="text-base leading-6 text-text-body">{section.text}</Text>
          </Section>
        ))}
      </View>
    </AuthScreen>
  );
}
