import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { firstValueFrom } from 'rxjs';

import { makeTestContext } from '@/lib/db/test-database';
import { renderWithProviders } from '@/test-utils/render';

import { createOverlay } from './commands';
import { DeleteOverlaySheet } from './DeleteOverlaySheet';
import { observeMissionOverlays } from './repository';

const mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const M = 'm1';
const TEXT = 'Delete Phase 1? Its items are not deleted. Any item that is not in another overlay moves back to Base.';

beforeEach(() => jest.clearAllMocks());

async function withOverlay() {
  const ctx = makeTestContext();
  const o = await createOverlay(ctx, { missionId: M, name: 'Phase 1' });
  if (!o.ok) throw new Error('setup');
  await renderWithProviders(<DeleteOverlaySheet overlayId={o.value.id} missionId={M} name="Phase 1" />, ctx);
  return ctx;
}

describe('DeleteOverlaySheet', () => {
  it('the popup\'s words in a sheet: Cancel beside a red Delete, and no ✕', async () => {
    await withOverlay();
    expect(screen.getByRole('header', { name: 'Delete overlay?' })).toBeTruthy();
    expect(screen.getByText(TEXT)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete' }).props.className).toContain('bg-danger-strong');
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('Delete deletes the overlay and closes the sheet', async () => {
    const ctx = await withOverlay();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalledTimes(1));
    expect(await firstValueFrom(observeMissionOverlays(ctx.db, M))).toEqual([]);
  });

  it('Cancel keeps it', async () => {
    const ctx = await withOverlay();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(await firstValueFrom(observeMissionOverlays(ctx.db, M))).toHaveLength(1);
  });
});
