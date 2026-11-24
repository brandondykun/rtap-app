import { screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { SyncMarkLabel } from './SyncMarkLabel';

describe('SyncMarkLabel', () => {
  it.each([
    ['synced', 'Synced', 'text-text-muted'],
    ['waiting', 'Waiting to upload', 'text-accent'],
    ['fixing', 'Needs fixing', 'text-danger'],
  ] as const)('%s reads "%s" in its colour, and is read out as its text', async (mark, text, colour) => {
    await renderWithProviders(<SyncMarkLabel mark={mark} />);
    expect(screen.getByText(text).props.className).toContain(colour);
    expect(screen.getByLabelText(text)).toBeTruthy();
  });

  it('sm uses the counts line type (CountsRow): semibold at the default size', async () => {
    await renderWithProviders(<SyncMarkLabel mark="synced" />);
    const cls = screen.getByText('Synced').props.className;
    expect(cls).toContain('font-semibold');
    expect(cls).not.toMatch(/text-(xs|sm|base|lg)/);
  });

  it('md is a step larger than sm', async () => {
    await renderWithProviders(<SyncMarkLabel mark="synced" size="md" />);
    expect(screen.getByText('Synced').props.className).toContain('text-base');
  });
});
