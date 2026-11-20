import { Text } from 'react-native';

/**
 * An error about the whole form (the server refused, no connection), in red under the button, the same style as a
 * field's own error. Shows nothing without a message.
 */
export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <Text accessibilityRole="alert" accessibilityLiveRegion="polite" className="font-mono text-sm text-danger">
      {message}
    </Text>
  );
}
