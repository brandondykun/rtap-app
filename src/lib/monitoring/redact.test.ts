import { redactLocation, redactUrlIds } from './redact';

describe('redactLocation', () => {
  it('redacts MGRS grids with or without spaces, at any precision', () => {
    expect(redactLocation('bad grid 18SUJ2348306479')).toBe('bad grid [grid]');
    expect(redactLocation('bad grid 18S UJ 23483 06479 here')).toBe('bad grid [grid] here');
    expect(redactLocation('zone 4QFJ')).toBe('zone [grid]');
    expect(redactLocation('typed 18suj234064')).toBe('typed [grid]');
  });

  it('redacts precise decimal coordinates', () => {
    expect(redactLocation('at 38.8977, -77.0365')).toBe('at [coord], [coord]');
    expect(redactLocation('{"lat":38.897712}')).toBe('{"lat":[coord]}');
  });

  it('leaves ordinary messages alone', () => {
    expect(redactLocation('[menu] no menu registered for point-actions')).toBe('[menu] no menu registered for point-actions');
    expect(redactLocation('took 12.5 ms, version 1.0.0')).toBe('took 12.5 ms, version 1.0.0');
  });
});

describe('redactUrlIds', () => {
  it('replaces mission, invite and request ids in addresses', () => {
    expect(redactUrlIds('POST https://api.rtap.app/api/v1/missions/0b1c2d3e-4f50-4617-8899-aabbccddeeff/start/')).toBe(
      'POST https://api.rtap.app/api/v1/missions/[id]/start/',
    );
    expect(
      redactUrlIds(
        '/api/v1/missions/0b1c2d3e-4f50-4617-8899-aabbccddeeff/join-requests/1a2b3c4d-0000-4000-8000-000000000000/approve/',
      ),
    ).toBe('/api/v1/missions/[id]/join-requests/[id]/approve/');
  });

  it('replaces public ids, which can be all letters', () => {
    expect(redactUrlIds('GET https://api.rtap.app/api/v1/users/lookup/ABCDEFGH/')).toBe(
      'GET https://api.rtap.app/api/v1/users/lookup/[id]/',
    );
    expect(redactUrlIds('/api/v1/missions/0b1c2d3e-4f50-4617-8899-aabbccddeeff/members/K7MQ4XRT/remove/')).toBe(
      '/api/v1/missions/[id]/members/[id]/remove/',
    );
  });

  it('drops query strings and fragments', () => {
    expect(redactUrlIds('https://x.powersync.journeyapps.com/sync/stream?token=abc&client=1#f')).toBe(
      'https://x.powersync.journeyapps.com/sync/stream',
    );
  });

  it('leaves addresses without ids alone', () => {
    expect(redactUrlIds('POST https://api.rtap.app/api/v1/sync/upload/')).toBe(
      'POST https://api.rtap.app/api/v1/sync/upload/',
    );
    expect(redactUrlIds('/api/v1/legal/privacy/')).toBe('/api/v1/legal/privacy/');
  });
});
