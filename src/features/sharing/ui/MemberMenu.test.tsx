import { menuTop } from './MemberMenu';

/** A 390 × 844 window with a 24 pt status bar and a 48 pt navigation bar; the ⋯ is 44 pt tall. */
const WINDOW = { height: 844, top: 24, bottom: 48 };
const at = (y: number) => ({ x: 330, y, width: 44, height: 44 });

describe('menuTop: where the ⋯ menu opens', () => {
  it('under the ⋯ when it fits', () => {
    expect(menuTop(at(200), 113, WINDOW)).toBe(200 + 44 + 8);
  });

  it('above the ⋯ near the bottom of the screen, so none of it is cut off', () => {
    expect(menuTop(at(720), 113, WINDOW)).toBe(720 - 8 - 113);
  });

  it('held on screen when it fits neither under nor over the ⋯', () => {
    expect(menuTop(at(60), 760, WINDOW)).toBe(24 + 8);
  });
});
