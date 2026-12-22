import { screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { FieldLabel } from './FieldLabel';

describe('FieldLabel', () => {
  it('keeps the capitals label out of screen readers and UI tests: the field under it carries the name', async () => {
    // Read aloud, "CALLSIGN" then "Callsign, text field" said it twice; on iOS a tap on "Callsign" found the label, not the box.
    await renderWithProviders(<FieldLabel>Callsign</FieldLabel>);
    const shown = screen.getByText('CALLSIGN', { includeHiddenElements: true });
    expect(shown.props.accessibilityElementsHidden).toBe(true);
    expect(shown.props.importantForAccessibility).toBe('no-hide-descendants');
  });
});
