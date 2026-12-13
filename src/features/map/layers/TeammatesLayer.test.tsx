import { act, waitFor } from '@testing-library/react-native';

import { makeTestContext } from '@/lib/db/test-database';
import { useAccount } from '@/stores/account';
import { DEFAULT_SETTINGS, useSettings } from '@/stores/settings';
import { INITIAL_TEAMMATES, useTeammates } from '@/stores/teammates';
import { mapboxMock } from '@/test-utils/mapbox-mock';
import { renderWithProviders } from '@/test-utils/render';
import { themeColors } from '@/theme/tokens';

import { MAP_IMAGE_IDS } from '../images/map-images';
import { TeammatesLayer } from './TeammatesLayer';
import { makeTeammateLabelStyle } from './styles';
import * as members from '@/features/sharing/roles';
import { POINT_LABEL_MIN_ZOOM } from './PointsLayer';

jest.mock('@rnmapbox/maps');

type Shape = { features: { id: string; properties: { label: string; stale: boolean; heading: number } }[] };

const NOW = 2_000_000;
const mate = (publicId: string, over = {}) => ({ publicId, lat: 38.9, lon: -77, heading: 45, accuracy: 4, seenAtMs: NOW - 1_000, source: 'live' as const, ...over });
const member = (publicId: string, callsign: string): members.Member => ({
  publicId, callsign, firstName: '', lastName: '', rank: '', missionCallsign: '', missionRank: '', missionRole: '', missionLeader: false, callsignNote: '', isOwner: false, joinedAt: '2026-01-01',
});

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  useTeammates.setState(INITIAL_TEAMMATES);
  useAccount.setState({ user: { public_id: 'me' } as never });
  jest.spyOn(members, 'observeMissionAccess').mockImplementation(() => {
    const { of } = jest.requireActual('rxjs');
    return of({ role: 'member', canInvite: false, members: [{ ...member('a', 'ALPHA'), missionRole: '110102', missionLeader: true }, member('nocall', '')] });
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  useSettings.setState(DEFAULT_SETTINGS);
});

const shape = () => mapboxMock().__props.ShapeSource.teammates.shape as Shape;

describe('TeammatesLayer', () => {
  it('draws each teammate that has a member row, labelled as Team names them', async () => {
    useTeammates.setState({ missionId: 'm1', byPublicId: { a: mate('a'), nocall: mate('nocall'), z: mate('z') } });
    await renderWithProviders(<TeammatesLayer missionId="m1" />, makeTestContext());
    await waitFor(() => expect(shape().features.map((f) => f.properties.label)).toEqual(['ALPHA', 'nocall']));
  });

  it('draws nothing for another mission', async () => {
    useTeammates.setState({ missionId: 'other', byPublicId: { a: mate('a') } });
    await renderWithProviders(<TeammatesLayer missionId="m1" />, makeTestContext());
    expect(shape().features).toEqual([]);
  });

  it('re-renders the ages every 10 s', async () => {
    useTeammates.setState({ missionId: 'm1', byPublicId: { a: mate('a', { seenAtMs: NOW - 55_000 }) } });
    await renderWithProviders(<TeammatesLayer missionId="m1" />, makeTestContext());
    await waitFor(() => expect(shape().features[0].properties).toMatchObject({ stale: false, label: 'ALPHA' }));
    await act(async () => jest.advanceTimersByTime(10_000));
    expect(shape().features[0].properties).toMatchObject({ stale: true, label: 'ALPHA\n1 min ago' });
  });

  it('stops ticking when it unmounts', async () => {
    const before = jest.getTimerCount();
    const view = await renderWithProviders(<TeammatesLayer missionId="m1" />, makeTestContext());
    expect(jest.getTimerCount()).toBeGreaterThan(before);
    await act(async () => view.unmount());
    expect(jest.getTimerCount()).toBe(before);
  });

  // Like point labels: zoomed out, the callsigns would crowd each other; the dots always show.
  it('shows labels only from the point label zoom in, and the dots at every zoom', async () => {
    await renderWithProviders(<TeammatesLayer missionId="m1" />, makeTestContext());
    const props = mapboxMock().__props;
    expect(props.SymbolLayer['teammates-labels'].minZoomLevel).toBe(POINT_LABEL_MIN_ZOOM);
    expect(props.SymbolLayer['teammates-icons'].minZoomLevel).toBeUndefined();
    expect(props.SymbolLayer['teammates-headings'].minZoomLevel).toBeUndefined();
  });

  it('has no press handler, and its label style follows the label size and a crisp outline', async () => {
    await renderWithProviders(<TeammatesLayer missionId="m1" />, makeTestContext());
    const props = mapboxMock().__props;
    expect(props.ShapeSource.teammates.onPress).toBeUndefined();
    expect(props.SymbolLayer['teammates-labels'].style).toMatchObject({ textSize: 12, textHaloWidth: 1, textHaloBlur: 0, textHaloColor: themeColors('dark')['point-symbol-halo'] });
    expect(props.SymbolLayer['teammates-labels'].style).not.toHaveProperty('iconImage');
    await act(async () => useSettings.getState().setLabelSize('large'));
    expect(props.SymbolLayer['teammates-labels'].style).toMatchObject(makeTeammateLabelStyle(themeColors('dark'), 15, 1));
  });

  it('draws each teammate as their role symbol, dimmed when stale', async () => {
    useTeammates.setState({ missionId: 'm1', byPublicId: { a: mate('a'), nocall: mate('nocall') } });
    await renderWithProviders(<TeammatesLayer missionId="m1" />, makeTestContext());
    await waitFor(() => expect(shape().features.map((f) => (f.properties as { sidc?: string }).sidc)).toEqual(['10032700711101020000', '10032700000000000000']));
    const style = mapboxMock().__props.SymbolLayer['teammates-icons'].style;
    expect(style).toMatchObject({ iconImage: ['get', 'sidc'], iconAllowOverlap: true, iconOpacity: ['case', ['get', 'stale'], 0.5, 1] });
    expect(style).not.toHaveProperty('iconRotate');
  });

  it('draws the direction cone under the disc, and the callsign on top', async () => {
    await renderWithProviders(<TeammatesLayer missionId="m1" />, makeTestContext());
    expect(Object.keys(mapboxMock().__props.SymbolLayer).filter((id) => id.startsWith('teammates-'))).toEqual(['teammates-headings', 'teammates-icons', 'teammates-labels']);
  });

  it('turns only the direction cone, with the map, and only for a fresh teammate with a heading', async () => {
    // A dimmed teammate's heading is old news, and the cone would show through their see-through disc.
    await renderWithProviders(<TeammatesLayer missionId="m1" />, makeTestContext());
    const props = mapboxMock().__props;
    const headings = props.SymbolLayer['teammates-headings'];
    expect(headings.filter).toEqual(['all', ['get', 'hasHeading'], ['!', ['get', 'stale']]]);
    expect(headings.style).toMatchObject({
      iconImage: MAP_IMAGE_IDS.teammateRoleHeading,
      iconRotate: ['get', 'heading'],
      iconRotationAlignment: 'map',
      iconAllowOverlap: true,
      iconOpacity: ['case', ['get', 'stale'], 0.5, 1],
    });
    expect(props.SymbolLayer['teammates-labels'].style).toMatchObject({ textColor: themeColors('dark')['map-label-text'] });
  });
});
