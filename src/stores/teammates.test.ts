import { INITIAL_TEAMMATES, useTeammates } from './teammates';

const member = { publicId: 'p1', lat: 38.9, lon: -77, heading: 90, accuracy: 5, ageMs: 0, source: 'live' as const };

beforeEach(() => useTeammates.setState(INITIAL_TEAMMATES));

describe('teammates store', () => {
  it('replaces everyone with a snapshot, dropping people not in it', () => {
    const s = useTeammates.getState();
    s.replace('m1', [member, { ...member, publicId: 'p2' }], 10_000);
    useTeammates.getState().replace('m1', [{ ...member, publicId: 'p3' }], 20_000);
    expect(Object.keys(useTeammates.getState().byPublicId)).toEqual(['p3']);
    expect(useTeammates.getState().missionId).toBe('m1');
  });

  it('sets seenAtMs from the local clock minus ageMs', () => {
    useTeammates.getState().replace('m1', [{ ...member, ageMs: 4_000 }], 100_000);
    expect(useTeammates.getState().byPublicId.p1).toEqual({
      publicId: 'p1',
      lat: 38.9,
      lon: -77,
      heading: 90,
      accuracy: 5,
      seenAtMs: 96_000,
      source: 'live',
    });
    useTeammates.getState().upsert('m1', { ...member, lat: 39, heading: null, ageMs: 250 }, 200_000);
    expect(useTeammates.getState().byPublicId.p1).toMatchObject({ lat: 39, heading: null, seenAtMs: 199_750 });
  });

  it('keeps a member\'s source', () => {
    useTeammates.getState().replace('m1', [{ ...member, source: 'background' }], 1_000);
    expect(useTeammates.getState().byPublicId.p1.source).toBe('background');
  });

  it('upserts a new person beside the others', () => {
    useTeammates.getState().replace('m1', [member], 1_000);
    useTeammates.getState().upsert('m1', { ...member, publicId: 'p2' }, 2_000);
    expect(Object.keys(useTeammates.getState().byPublicId).sort()).toEqual(['p1', 'p2']);
  });

  it('ignores updates for another mission', () => {
    useTeammates.getState().replace('m1', [member], 1_000);
    useTeammates.getState().upsert('m2', { ...member, publicId: 'p2' }, 2_000);
    useTeammates.getState().upsert('m2', { ...member, lat: 10 }, 2_000);
    expect(useTeammates.getState().byPublicId).toEqual({ p1: expect.objectContaining({ lat: 38.9 }) });
  });

  it('ignores upserts before any snapshot', () => {
    useTeammates.getState().upsert('m1', member, 1_000);
    expect(useTeammates.getState().byPublicId).toEqual({});
  });

  it('removes a person', () => {
    useTeammates.getState().replace('m1', [member, { ...member, publicId: 'p2' }], 1_000);
    useTeammates.getState().remove('p1');
    expect(Object.keys(useTeammates.getState().byPublicId)).toEqual(['p2']);
    useTeammates.getState().remove('nobody');
    expect(Object.keys(useTeammates.getState().byPublicId)).toEqual(['p2']);
  });

  it('clear empties the store and forgets the mission', () => {
    useTeammates.getState().replace('m1', [member], 1_000);
    useTeammates.getState().clear();
    expect(useTeammates.getState().byPublicId).toEqual({});
    expect(useTeammates.getState().missionId).toBeNull();
    useTeammates.getState().upsert('m1', member, 2_000);
    expect(useTeammates.getState().byPublicId).toEqual({});
  });
});
