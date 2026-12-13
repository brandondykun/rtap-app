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
  it("shows the line's total length in the points row, in the distance color", async () => {
    await open();
    const total = formatDistance(totalLength(POINTS));
    expect(screen.getByLabelText(`Points, 3, ${total} total`)).toBeTruthy();
    expect(screen.getByTestId('points-total')).toHaveTextContent(total);
    expect(screen.getByTestId('points-total').props.className).toContain('text-value-distance');
  });
});
