import ms from 'milsymbol';
import { View } from 'react-native';

import { SymbolImage } from './SymbolImage';

/** How much taller the leader mark makes a dismounted individual symbol (milsymbol draws it above the frame). */
const LEADER_HEIGHT_RATIO = (() => {
  const plain = new ms.Symbol('10032700000000000000').getSize().height;
  const leader = new ms.Symbol('10032700710000000000').getSize().height;
  return leader / plain;
})();

/** Whether a dismounted individual SIDC carries the Leader individual amplifier (71, positions 9-10). */
const isLeader = (sidc: string) => sidc.slice(4, 6) === '27' && sidc.slice(8, 10) === '71';

/**
 * A teammate's role symbol in a fixed box. The frame fits the box with or without the leader mark: a leader's symbol is
 * drawn taller, its mark rising above the box, so switching Leader on never shrinks the frame.
 */
export function RoleSymbolImage({ sidc, width, height }: { sidc: string; width: number; height: number }) {
  const drawn = isLeader(sidc) ? height * LEADER_HEIGHT_RATIO : height;
  return (
    <View testID="role-symbol-box" style={{ width, height }} className="items-center justify-end">
      <SymbolImage sidc={sidc} width={width} height={drawn} />
    </View>
  );
}
