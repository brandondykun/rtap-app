import { LINE_TYPES, lineLabel, lineNamePrefix, lineStyle, lineTypeInfo, lineTypeOf } from './line-types';

describe('line types', () => {
  it('has the agreed types with prefixes and styles', () => {
    expect(LINE_TYPES.map((t) => [t.id, t.prefix, t.dash, t.width, t.endArrow, t.decoration])).toEqual([
      ['phase-line', 'PL', 'solid', 'normal', false, 'none'],
      ['line-of-departure', 'LD', 'solid', 'normal', false, 'none'],
      ['limit-of-advance', 'LOA', 'solid', 'normal', false, 'none'],
      ['boundary', null, 'solid', 'heavy', false, 'none'],
      // FM 1-02.2 table 5-17: "ROUTE", no arrowhead (direction is a separate arrow by the label).
      ['route', 'ROUTE', 'solid', 'normal', false, 'none'],
      // Table 5-9 shows the axis's name alone.
      ['axis-of-advance', null, 'solid', 'wide', true, 'none'],
      ['flot', 'FLOT', 'solid', 'normal', false, 'flot-arcs'],
      ['restrictive-fire-line', 'RFL', 'solid', 'normal', false, 'none'],
      ['coordinated-fire-line', 'CFL', 'dashed', 'normal', false, 'none'],
      ['fscl', 'FSCL', 'solid', 'normal', false, 'none'],
      // FM 1-02.2 tables 5-8 and 5-17.
      ['feba', 'FEBA', 'solid', 'normal', false, 'none'],
      ['ld-lc', 'LD/LC', 'solid', 'normal', false, 'none'],
      ['final-coordination-line', 'FCL', 'solid', 'normal', false, 'none'],
      ['probable-line-of-deployment', 'PLD', 'dashed', 'normal', false, 'none'],
      ['battle-handover-line', 'BHL', 'solid', 'normal', false, 'none'],
      ['release-line', 'RL', 'solid', 'normal', false, 'none'],
      ['delay-line', 'DLY', 'solid', 'normal', false, 'none'],
      ['bridgehead-line', 'BL', 'solid', 'normal', false, 'none'],
      ['main-supply-route', 'MSR', 'solid', 'normal', false, 'none'],
      ['alternate-supply-route', 'ASR', 'solid', 'normal', false, 'none'],
    ]);
    expect(lineTypeInfo('ld-lc').label).toBe('Line of departure / line of contact');
    expect(lineTypeInfo('feba').label).toBe('Forward edge of the battle area');
    expect(lineTypeInfo('fscl').label).toBe('Fire support coordination line');
  });

  it('labels with the prefix once, and boundaries with the name only', () => {
    expect(lineLabel('phase-line', 'RED')).toBe('PL RED');
    expect(lineLabel('phase-line', 'PL RED')).toBe('PL RED');
    // Case-sensitive: names are typed upper-case (the field uses autoCapitalize="characters").
    expect(lineLabel('phase-line', 'pl red')).toBe('PL pl red');
    expect(lineLabel('boundary', 'NORTH')).toBe('NORTH');
    // Auto names already carry the prefix.
    expect(lineLabel('phase-line', 'PL-3')).toBe('PL-3');
    expect(lineLabel('route', 'PL-3')).toBe('ROUTE PL-3');
    expect(lineLabel('route', 'ROUTE-2')).toBe('ROUTE-2');
    // Routes named before the prefix became ROUTE keep their name as it is.
    expect(lineLabel('route', 'RTE-1')).toBe('RTE-1');
    expect(lineLabel('route', 'RTE FELA')).toBe('RTE FELA');
    // An axis shows its name alone, auto name included.
    expect(lineLabel('axis-of-advance', 'DAVID')).toBe('DAVID');
    expect(lineLabel('axis-of-advance', 'AXIS-1')).toBe('AXIS-1');
    expect(lineLabel('ld-lc', 'JADE')).toBe('LD/LC JADE');
    expect(lineLabel('restrictive-fire-line', ' ALPHA ')).toBe('RFL ALPHA');
  });

  it('stores the type in style JSON and falls back to phase line', () => {
    expect(lineTypeOf(lineStyle('route'))).toBe('route');
    expect(lineTypeOf(null)).toBe('phase-line');
    expect(lineTypeOf('not json')).toBe('phase-line');
    expect(lineTypeOf('{"lineType":"nope"}')).toBe('phase-line');
  });

  it('names new lines after the type prefix, BDY for boundaries', () => {
    expect(lineNamePrefix('phase-line')).toBe('PL');
    expect(lineNamePrefix('boundary')).toBe('BDY');
    expect(lineNamePrefix('axis-of-advance')).toBe('AXIS');
    expect(lineNamePrefix('route')).toBe('ROUTE');
  });
});
