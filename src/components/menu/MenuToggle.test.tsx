import { screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { MenuToggle } from './MenuToggle';

describe('MenuToggle', () => {
  it('names the switch, and keeps the shown label out of screen readers and UI tests so it is not said twice', async () => {
    // Read aloud, the label then "Long press to add unit, switch" said it twice; on iOS a tap on the name found the label.
    await renderWithProviders(<MenuToggle label="Long press to add unit" value={false} onValueChange={() => {}} />);
    expect(screen.getByLabelText('Long press to add unit').props.value).toBe(false);
    const shown = screen.getByText('Long press to add unit', { includeHiddenElements: true });
    expect(shown.props.accessibilityElementsHidden).toBe(true);
    expect(shown.props.importantForAccessibility).toBe('no-hide-descendants');
  });
});
