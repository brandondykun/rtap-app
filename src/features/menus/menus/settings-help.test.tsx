import { screen, within } from '@testing-library/react-native';

import { CALLSIGN_DEFAULT_LINE } from '@/features/sharing/messages';
import { renderWithProviders } from '@/test-utils/render';

import { SETTINGS_HELP } from './settings-help';
import { SettingsScreen } from '@/features/settings/SettingsScreen';

const mockRouter = { push: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
  useRouter: () => mockRouter,
}));

/**
 * Each setting on the Settings screen (portrait), in screen order: a section's segmented choice (by the section's name, or the
 * section itself when it has no toggles), then its toggles.
 */
async function menuSettings(): Promise<string[]> {
  await renderWithProviders(<SettingsScreen />);
  return screen.getAllByTestId(/^menu-section-/).flatMap((section) => {
    const name = (section.props.testID as string).replace('menu-section-', '');
    const toggles = within(section).queryAllByRole('switch').map((t) => t.props.accessibilityLabel as string);
    const choice = within(section).queryAllByRole('button').some((b) => b.props.accessibilityState?.selected !== undefined);
    return [...(choice || toggles.length === 0 ? [name] : []), ...toggles];
  });
}

describe('SETTINGS_HELP', () => {
  it('explains every setting on the Settings screen, in screen order, and nothing that is gone', async () => {
    expect(SETTINGS_HELP.map((h) => h.name)).toEqual(await menuSettings());
  });

  it('says the Callsign is a default, with a different one per mission', () => {
    expect(SETTINGS_HELP.find((h) => h.name === 'Callsign')!.help).toContain(CALLSIGN_DEFAULT_LINE);
  });

  it('gives each an explanation', () => {
    for (const h of SETTINGS_HELP) expect(h.help.length).toBeGreaterThan(10);
  });
});
