import { closeReasonOf, liveUrl, parseServerMessage } from './protocol';

const member = { publicId: 'p1', lat: 38.9, lon: -77, heading: 90, accuracy: 5, ageMs: 1200, source: 'live' as const };

describe('parseServerMessage', () => {
  it('parses a snapshot', () => {
    expect(parseServerMessage(JSON.stringify({ type: 'snapshot', members: [member, { ...member, publicId: 'p2', heading: null }] }))).toEqual({
      type: 'snapshot',
      members: [member, { ...member, publicId: 'p2', heading: null }],
    });
  });

  it('parses an empty snapshot', () => {
    expect(parseServerMessage('{"type":"snapshot","members":[]}')).toEqual({ type: 'snapshot', members: [] });
  });

  it('parses a position and keeps only the protocol fields', () => {
    expect(parseServerMessage(JSON.stringify({ type: 'position', ...member, extra: 1 }))).toEqual({ type: 'position', ...member });
  });

  it('treats an absent source as live and keeps background', () => {
    const { source: _s, ...bare } = member;
    expect(parseServerMessage(JSON.stringify({ type: 'position', ...bare }))).toEqual({ type: 'position', ...member, source: 'live' });
    expect(parseServerMessage(JSON.stringify({ type: 'position', ...member, source: 'background' }))).toMatchObject({ source: 'background' });
    expect(parseServerMessage(JSON.stringify({ type: 'position', ...member, source: 'odd' }))).toMatchObject({ source: 'live' });
  });

  it('reads an unknown source as live without dropping the snapshot', () => {
    const odd = { ...member, publicId: 'p2', source: 'manual' };
    expect(parseServerMessage(JSON.stringify({ type: 'snapshot', members: [member, odd] }))).toEqual({
      type: 'snapshot',
      members: [member, { ...odd, source: 'live' }],
    });
  });

  it('parses location_stopped', () => {
    expect(parseServerMessage('{"type":"location_stopped","at":"2026-12-09T10:00:00Z"}')).toEqual({ type: 'location_stopped', at: '2026-12-09T10:00:00Z' });
    expect(parseServerMessage('{"type":"location_stopped"}')).toBeNull();
  });

  it('parses gone', () => {
    expect(parseServerMessage('{"type":"gone","publicId":"p1"}')).toEqual({ type: 'gone', publicId: 'p1' });
  });

  it.each([
    ['not JSON', 'nope'],
    ['a JSON array', '[]'],
    ['null', 'null'],
    ['an unknown type', '{"type":"hello"}'],
    ['no type', '{"publicId":"p1"}'],
    ['gone without publicId', '{"type":"gone"}'],
    ['snapshot without members', '{"type":"snapshot"}'],
    ['snapshot with a bad member', JSON.stringify({ type: 'snapshot', members: [{ ...member, lat: 'x' }] })],
    ['position with a string lat', JSON.stringify({ type: 'position', ...member, lat: '38.9' })],
    ['position without heading', JSON.stringify({ type: 'position', ...member, heading: undefined })],
    ['position without ageMs', JSON.stringify({ type: 'position', ...member, ageMs: undefined })],
    ['position with a numeric publicId', JSON.stringify({ type: 'position', ...member, publicId: 3 })],
  ])('rejects %s', (_label, raw) => {
    expect(parseServerMessage(raw)).toBeNull();
  });
});

describe('liveUrl', () => {
  it('maps https to wss', () => {
    expect(liveUrl('https://api.rtap.app', 'm-1')).toBe('wss://api.rtap.app/ws/v1/live/?mission=m-1');
  });

  it('maps http to ws', () => {
    expect(liveUrl('http://192.168.1.5:8000', 'm-1')).toBe('ws://192.168.1.5:8000/ws/v1/live/?mission=m-1');
  });

  it('encodes the mission id', () => {
    expect(liveUrl('https://api.rtap.app', 'a b&c')).toBe('wss://api.rtap.app/ws/v1/live/?mission=a%20b%26c');
  });
});

describe('closeReasonOf', () => {
  it.each([
    [4001, 'token_invalid'],
    [4002, 'session_revoked'],
    [4003, 'not_a_member'],
    [4004, 'subscription_required'],
    [4005, 'live_unavailable'],
    [4006, 'auth_timeout'],
    [4007, 'bad_message'],
    [4008, 'mission_not_running'],
    [4009, 'terms_needed'],
    [1011, 'internal_error'],
  ])('maps %i to %s', (code, reason) => {
    expect(closeReasonOf(code)).toBe(reason);
  });

  it.each([1000, 1006, 4000, 4010])('has no reason for %i', (code) => {
    expect(closeReasonOf(code)).toBeNull();
  });
});
