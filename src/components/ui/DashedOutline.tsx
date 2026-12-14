import { useState, type ReactNode } from 'react';
import { View, type ViewProps } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

type Props = Omit<ViewProps, 'children'> & {
  children: ReactNode;
  /** The dashes' color and stroke width (points). */
  color: string;
  width: number;
  /** The corner radius (points), as the box's own. */
  radius: number;
  /** Dash and gap lengths (points). React Native's own dashed border can't set these, so this draws the edge itself. */
  dash: readonly [number, number];
};

const EDGE = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;

/**
 * A box with a dashed edge whose dashes are a set length (the request card's tighter dashes). The edge is drawn over
 * the box's size once it is known (a frame after it first lays out), under the content, and never takes touches.
 * Give the box its own padding and fill through `className` / `style`; leave out any border.
 */
export function DashedOutline({ children, color, width, radius, dash, testID, onLayout, ...rest }: Props) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const inset = width / 2;
  return (
    <View
      testID={testID}
      {...rest}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        setSize((s) => (s && s.w === w && s.h === h ? s : { w, h }));
        onLayout?.(e);
      }}>
      {size ? (
        // Pinned to every edge of the box, not given its size in points: a box of a fractional height would otherwise get a
        // canvas rounded down, cutting the bottom dashes thinner than the top ones.
        <Svg testID={testID ? `${testID}-edge` : undefined} style={EDGE} pointerEvents="none">
          <Rect
            testID={testID ? `${testID}-edge-rect` : undefined}
            x={inset}
            y={inset}
            width={Math.max(0, size.w - width)}
            height={Math.max(0, size.h - width)}
            rx={Math.max(0, radius - inset)}
            ry={Math.max(0, radius - inset)}
            fill="none"
            stroke={color}
            strokeWidth={width}
            strokeDasharray={dash.join(' ')}
          />
        </Svg>
      ) : null}
      {children}
    </View>
  );
}
