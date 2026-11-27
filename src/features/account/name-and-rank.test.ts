import { nameAndRank } from './name-and-rank';

describe('nameAndRank', () => {
  it.each([
    [{ rank: 'SGT', first_name: 'John', last_name: 'Smith' }, 'SGT John Smith'],
    [{ rank: 'SGT' }, 'SGT'],
    [{ first_name: 'John', last_name: 'Smith' }, 'John Smith'],
    [{ rank: ' Lt Cmdr ', last_name: 'Doe' }, 'Lt Cmdr Doe'],
    [{}, ''], // a user cached before the update
    [{ rank: null, first_name: '  ', last_name: undefined }, ''],
  ])('nameAndRank(%j) is %j', (p, out) => expect(nameAndRank(p)).toBe(out));
});
