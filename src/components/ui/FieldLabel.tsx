import { Text } from 'react-native';

/** A field's label over it: small capitals, muted (the design's field label; a mission's callsign page, the sheets). */
export function FieldLabel({ children }: { children: string }) {
  // Shown only: the field below carries the name for screen readers (and UI tests), so it isn't said twice.
  return <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="text-xs font-semibold uppercase tracking-widest text-text-muted">{children.toUpperCase()}</Text>;
}
