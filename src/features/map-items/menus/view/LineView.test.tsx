import { screen } from '@testing-library/react-native';
import { firstValueFrom } from 'rxjs';

import { formatDistance } from '@/lib/geo/format/measure';
import { makeTestContext } from '@/lib/db/test-database';
import { useSettings } from '@/stores/settings';
import { renderWithProviders } from '@/test-utils/render';

import { placeLine } from '../../commands';
import { totalLength } from '../../line-measure';
import { observeItem, type MapItemSnapshot } from '../../repository';
import { LineView } from './LineView';

const POINTS = [
  { lat: 38.9, lon: -77 },
  { lat: 38.91, lon: -77 },
  { lat: 38.91, lon: -76.99 },
];

beforeEach(() => useSettings.setState({ coordinateFormat: 'mgrs' }));

async function open() {
  const ctx = makeTestContext();
  const r = await placeLine(ctx, { missionId: 'm1', points: POINTS, lineType: 'phase-line', name: 'RED' });
  if (!r.ok) throw new Error('setup');
  const item = (await firstValueFrom(observeItem(ctx.db, r.value.id))) as MapItemSnapshot;
  await renderWithProviders(<LineView item={item} hidden={false} />, ctx);
}

describe('LineView', () => {
  it("shows the line's total length on its own line under the subtitle, the value in the distance color", async () => {
    await open();
    const total = formatDistance(totalLength(POINTS));
    expect(screen.getByTestId('item-subtitle-detail')).toHaveTextContent(`${total} long`);
    expect(screen.getByTestId('line-length').props.className).toContain('text-value-distance');
    expect(screen.getByTestId('line-title').props.accessibilityLabel).toBe(`RED, Phase line · 3 points, ${total} long`);
    // Not in the points row, which has no room for it in landscape.
    expect(screen.getByLabelText('Points, 3')).toBeTruthy();
  });
});
