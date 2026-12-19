import { screensOverMap } from './screens-over-map';

const stack = (...names: string[]) => ({ routes: names.map((name) => ({ name })) });
/** How expo-router nests the root layout's stack in the container's state. */
const rooted = (...names: string[]) => ({ routes: [{ name: '__root', state: stack(...names) }] });

describe('screensOverMap', () => {
  it('nothing open: nothing to close', () => {
    expect(screensOverMap(rooted('index'))).toBe(0);
    expect(screensOverMap(undefined)).toBe(0);
  });
  it('no map: everything over the missions closes', () => {
    expect(screensOverMap(rooted('index', 'menu', 'account/index'))).toBe(2);
  });
  it('the map stays: only what is over it closes', () => {
    expect(screensOverMap(rooted('index', 'missions/[missionId]'))).toBe(0);
    expect(screensOverMap(rooted('index', 'missions/[missionId]', 'menu', 'team/[missionId]'))).toBe(2);
  });
  it('a map opened over another map: the top one stays', () => {
    expect(screensOverMap(rooted('index', 'missions/[missionId]', 'team/[missionId]', 'missions/[missionId]', 'menu'))).toBe(1);
  });
  it('reads an unwrapped stack too', () => {
    expect(screensOverMap(stack('index', 'missions/[missionId]', 'menu'))).toBe(1);
  });
});
