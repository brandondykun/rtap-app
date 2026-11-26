import { formatMissionCode, formatPersonCode, parseCode, scanMessage } from './codes';

const PERSON = 'ABCD-EF23';
const JOIN = 'Zx9_-k3LmN0pQrStUvWxYz';

describe('codes', () => {
  it('round-trips a person code', () => {
    expect(formatPersonCode(PERSON)).toBe('rtap:u1:ABCD-EF23');
    expect(parseCode(formatPersonCode(PERSON))).toEqual({ kind: 'person', publicId: PERSON });
  });

  it('round-trips a mission code', () => {
    expect(formatMissionCode(JOIN)).toBe(`rtap:j1:${JOIN}`);
    expect(parseCode(formatMissionCode(JOIN))).toEqual({ kind: 'mission', code: JOIN });
  });

  it('reads a code with whitespace around it', () => {
    expect(parseCode(`  ${formatPersonCode(PERSON)}\n`)).toEqual({ kind: 'person', publicId: PERSON });
  });

  it('parseCode rejects anything else', () => {
    for (const text of [
      '',
      '   ',
      'hello world',
      'https://www.rtap.app/terms',
      'rtap:x9:ABCD-EF23',
      'rtap:x9:..',
      'rtap:u1:',
      'rtap:j1:',
      'rtap:u1:not an id',
      'rtap:u1:ABCD-EF23-extra',
      'rtap:u1:abcd-ef23',
      'rtap:u1:ABCD-EF10', // 1 and 0 aren't in the ID alphabet
      'rtap:j1:has spaces in it',
      'rtap:j1:../../etc',
      'RTAP:U1:ABCD-EF23',
      `rtap:j1:${'a'.repeat(200)}`,
      'xrtap:u1:ABCD-EF23',
    ]) {
      expect(parseCode(text)).toEqual({ kind: 'unknown' });
    }
  });

  it('says why a scanned code is the wrong kind, and nothing for the right one', () => {
    expect(scanMessage('person', parseCode(formatPersonCode(PERSON)))).toBeNull();
    expect(scanMessage('mission', parseCode(formatMissionCode(JOIN)))).toBeNull();
    expect(scanMessage('person', parseCode(formatMissionCode(JOIN)))).toBe("That's a mission code. Scan a person's code to invite them.");
    expect(scanMessage('mission', parseCode(formatPersonCode(PERSON)))).toBe("That's a person's code. Scan a mission's code to request to join.");
    expect(scanMessage('person', parseCode('hello'))).toBe("That isn't an RTAP code. Scan a code shown in the RTAP app.");
    expect(scanMessage('mission', parseCode(''))).toBe("That isn't an RTAP code. Scan a code shown in the RTAP app.");
  });
});
