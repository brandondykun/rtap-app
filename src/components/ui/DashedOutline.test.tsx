import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { DashedOutline } from './DashedOutline';

describe('DashedOutline', () => {
  it('draws its edge as short dashes once it knows its size, inset so the stroke isn\'t cut, under its content', async () => {
    await render(
      <DashedOutline testID="box" color="black" width={2} radius={20} dash={[4, 3]}>
        <Text>Inside</Text>
      </DashedOutline>,
    );
    expect(screen.getByText('Inside')).toBeTruthy();
    expect(screen.queryByTestId('box-edge')).toBeNull();
    await act(async () => screen.getByTestId('box').props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 80 } } }));
    const edge = screen.getByTestId('box-edge-rect');
    expect(edge.props.strokeDasharray).toEqual(['4', '3']);
    expect(edge.props.strokeWidth).toBe(2);
    // Inset by half the stroke, so it isn't cut at the box's edge.
    expect([edge.props.x, edge.props.y, edge.props.width, edge.props.height]).toEqual([1, 1, 298, 78]);
    // It fills the box exactly: pinned to every edge, not sized in whole points.
    const svg = screen.getByTestId('box-edge');
    expect(svg.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 })]));
  });
});
