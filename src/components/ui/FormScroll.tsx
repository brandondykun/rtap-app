import type { ComponentProps } from 'react';
import { Platform, ScrollView } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

/**
 * A scroll view that keeps a focused field above the keyboard (the account screens, Settings). iOS uses React Native's
 * own ScrollView, which adjusts inside UIKit's keyboard animation: iOS's Passwords bar over the keyboard sends extra
 * keyboard-frame changes a moment after a field is focused, and with keyboard-controller's view the keyboard blinked
 * then on every password field (other apps, on UIKit's handling, don't). Android keeps keyboard-controller's view, which
 * keeps the button under the field in view too.
 */
export function FormScroll({ bottomOffset, ...props }: ComponentProps<typeof KeyboardAwareScrollView>) {
  if (Platform.OS === 'ios') return <ScrollView automaticallyAdjustKeyboardInsets {...props} />;
  return <KeyboardAwareScrollView bottomOffset={bottomOffset} {...props} />;
}
