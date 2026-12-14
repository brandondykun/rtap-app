import { act, fireEvent, screen } from '@testing-library/react-native';
import { Text, View } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';

import { MenuActions } from './MenuActions';
import { MenuButton } from './MenuButton';
import { MenuColumns } from './MenuColumns';
import { MenuCountButton } from './MenuCountButton';
import { MenuHeader } from './MenuHeader';
import { MenuListItem } from './MenuListItem';
import { MenuRow } from './MenuRow';
import { MenuSection } from './MenuSection';
import { MenuTileButton } from './MenuTileButton';
import { MenuToggle } from './MenuToggle';
import { MenuVertexRow } from './MenuVertexRow';

describe('menu primitives', () => {
  it('MenuHeader shows the title and runs both actions', async () => {
    const cancel = jest.fn();
    const add = jest.fn();
    await renderWithProviders(
      <MenuHeader title="Add point" leading={{ label: 'Cancel', onPress: cancel }} trailing={{ label: 'Add', icon: 'check', onPress: add }} />,
    );
    expect(screen.getByRole('header')).toHaveTextContent('Add point');
    await fireEvent.press(screen.getByText('Cancel'));
    await fireEvent.press(screen.getByLabelText('Add'));
    expect(cancel).toHaveBeenCalled();
    expect(add).toHaveBeenCalled();
  });

  it('MenuHeader can show an icon-only trailing button, labelled for screen readers', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<MenuHeader title="Layers" trailing={{ label: 'Open search', icon: 'magnify', iconOnly: true, onPress }} />);
    expect(screen.queryByText('Open search')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Open search'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('MenuHeader gives every button the same height, icon-only or with text', async () => {
    await renderWithProviders(
      <MenuHeader title="Unit" leading={{ label: 'Close', icon: 'close', iconOnly: true, onPress: jest.fn() }} trailing={{ label: 'Edit', icon: 'pencil', onPress: jest.fn() }} />,
    );
    const height = (label: string) => String(screen.getByLabelText(label).props.className).match(/\bh-\d+\b/)?.[0];
    expect(height('Close')).toBeDefined();
    expect(height('Close')).toBe(height('Edit'));
  });

  it('MenuHeader puts a second icon button beside the trailing one, and an icon button can carry a count, read after it', async () => {
    const search = jest.fn();
    const manage = jest.fn();
    await renderWithProviders(
      <MenuHeader
        title="Team"
        secondary={{ label: 'Open search', icon: 'magnify', iconOnly: true, onPress: search }}
        trailing={{ label: 'Manage team', icon: 'account-cog-outline', iconOnly: true, onPress: manage, count: { value: 2, label: '2 requests waiting', testID: 'manage-count' } }}
      />,
    );
    expect(screen.getByRole('header')).toHaveTextContent(/^Team$/);
    expect(screen.getByTestId('manage-count')).toHaveTextContent('2');
    await fireEvent.press(screen.getByLabelText('Open search'));
    await fireEvent.press(screen.getByLabelText('Manage team, 2 requests waiting'));
    expect(search).toHaveBeenCalledTimes(1);
    expect(manage).toHaveBeenCalledTimes(1);
  });

  it('MenuHeader disables the primary action', async () => {
    const add = jest.fn();
    await renderWithProviders(<MenuHeader title="Add point" trailing={{ label: 'Add', onPress: add, disabled: true }} />);
    expect(screen.getByLabelText('Add')).toBeDisabled();
    await fireEvent.press(screen.getByLabelText('Add'));
    expect(add).not.toHaveBeenCalled();
  });

  it('MenuSection renders its label and children', async () => {
    await renderWithProviders(
      <MenuSection label="Affiliation">
        <Text>child</Text>
      </MenuSection>,
    );
    expect(screen.getByText('Affiliation')).toBeTruthy();
    expect(screen.getByText('child')).toBeTruthy();
  });

  it('MenuButton has a compact variant with less padding for map bars', async () => {
    await renderWithProviders(
      <>
        <MenuButton label="Normal" icon="close" onPress={() => {}} />
        <MenuButton label="Small" icon="close" onPress={() => {}} compact />
      </>,
    );
    expect(screen.getByLabelText('Normal').props.className).toContain('px-4 py-3');
    expect(screen.getByLabelText('Small').props.className).toContain('px-3 py-2');
    expect(screen.getByLabelText('Small').props.className).not.toContain('py-3');
    expect(screen.getByLabelText('Small').props.className).toContain('min-h-10');
    expect(screen.getByLabelText('Small').props.hitSlop).toEqual({ top: 4, bottom: 4, left: 3, right: 3 });
  });

  it('MenuRow and MenuButton are pressable', async () => {
    const row = jest.fn();
    const button = jest.fn();
    await renderWithProviders(
      <>
        <MenuRow label="Switch mission" icon="swap-horizontal" onPress={row} />
        <MenuButton label="Center" icon="crosshairs" onPress={button} />
        <MenuButton label="Me" icon="crosshairs-gps" onPress={button} disabled />
      </>,
    );
    await fireEvent.press(screen.getByText('Switch mission'));
    await fireEvent.press(screen.getByText('Center'));
    expect(row).toHaveBeenCalledTimes(1);
    expect(button).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Me')).toBeDisabled();
  });

  it('MenuToggle reports the new value', async () => {
    const onValueChange = jest.fn();
    await renderWithProviders(<MenuToggle label="Hidden on map" value={false} onValueChange={onValueChange} />);
    await fireEvent(screen.getByLabelText('Hidden on map'), 'valueChange', true);
    expect(onValueChange).toHaveBeenCalledWith(true);
  });

  it('MenuActions needs a second tap to confirm', async () => {
    const onConfirm = jest.fn();
    await renderWithProviders(
      <MenuActions destructive={{ label: 'Delete point', confirmLabel: 'Tap again to delete', onConfirm }} />,
    );
    await fireEvent.press(screen.getByText('Delete point'));
    expect(onConfirm).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Tap again to delete'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('MenuActions disarms after a pause and after confirming', async () => {
    jest.useFakeTimers();
    try {
      const onConfirm = jest.fn();
      await renderWithProviders(
        <MenuActions destructive={{ label: 'Delete point', confirmLabel: 'Tap again to delete', onConfirm }} />,
      );
      await fireEvent.press(screen.getByText('Delete point'));
      expect(screen.getByText('Tap again to delete')).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(4000);
      });
      expect(screen.getByText('Delete point')).toBeTruthy();
      expect(onConfirm).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByText('Delete point'));
      await fireEvent.press(screen.getByText('Tap again to delete'));
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Delete point')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('MenuListItem has separate row and trailing targets', async () => {
    const onPress = jest.fn();
    const onEye = jest.fn();
    await renderWithProviders(
      <MenuListItem title="HOS-1" subtitle="Hidden · 18S UJ 1 2" onPress={onPress} trailing={{ icon: 'eye-off-outline', label: 'Show HOS-1', onPress: onEye }} dimmed />,
    );
    await fireEvent.press(screen.getByLabelText('Show HOS-1'));
    expect(onEye).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('HOS-1'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('HOS-1').props.accessibilityHint).toBe('Hidden · 18S UJ 1 2');
  });

  it('MenuListItem disabled ignores presses, reports disabled and needs no onPress', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<MenuListItem title="HOS-1" subtitle="Not sharing" disabled onPress={onPress} />);
    const row = screen.getByLabelText('HOS-1');
    expect(row.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(row);
    expect(onPress).not.toHaveBeenCalled();
    await renderWithProviders(<MenuListItem title="HOS-2" disabled />);
  });

  it('MenuListItem without disabled still needs onPress', () => {
    // @ts-expect-error onPress is required unless the row is disabled
    void (<MenuListItem title="HOS-1" />);
  });

  it('MenuListItem gives screen readers its value when given one, and no text otherwise', async () => {
    await renderWithProviders(<MenuListItem title="HOS-1" subtitle="Map open" accessibilityValue={{ text: 'Map open' }} disabled />);
    expect(screen.getByLabelText('HOS-1').props.accessibilityValue).toEqual({ text: 'Map open' });
    await renderWithProviders(<MenuListItem title="HOS-2" subtitle="Hidden" onPress={jest.fn()} />);
    expect(screen.getByLabelText('HOS-2').props.accessibilityValue?.text).toBeUndefined();
  });

  it('MenuListItem keeps an empty column when its secondary is null, so columns line up', async () => {
    const eye = { icon: 'eye-outline' as const, label: 'Hide HOS-1', onPress: jest.fn() };
    const first = await renderWithProviders(<MenuListItem title="HOS-1" onPress={jest.fn()} secondary={null} trailing={eye} />);
    expect(screen.getByTestId('list-column-empty')).toBeTruthy();
    await first.unmount();
    await renderWithProviders(<MenuListItem title="HOS-1" onPress={jest.fn()} trailing={eye} />);
    expect(screen.queryByTestId('list-column-empty')).toBeNull();
  });

  it('MenuCountButton shows its icon and text and is pressable by its label', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<MenuCountButton icon="eye-outline" text="8/9" label="Show all" onPress={onPress} />);
    expect(screen.getByLabelText('Show all')).toHaveTextContent(/8\/9/);
    await fireEvent.press(screen.getByLabelText('Show all'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('MenuVertexRow: row, remove and insert are separate targets; remove can be disabled', async () => {
    const onPress = jest.fn();
    const onRemove = jest.fn();
    const onInsertAfter = jest.fn();
    await renderWithProviders(
      <MenuVertexRow number={2} title="18S UJ 24250 07313" detail="+0.75 km" selected onPress={onPress} onRemove={onRemove} onInsertAfter={onInsertAfter} removeDisabled />,
    );
    expect(screen.getByLabelText(/^Point 2,/)).toBeSelected();
    await fireEvent.press(screen.getByLabelText('Insert after point 2'));
    expect(onInsertAfter).toHaveBeenCalled();
    expect(screen.getByLabelText('Remove point 2')).toBeDisabled();
    await fireEvent.press(screen.getByLabelText(/^Point 2,/));
    expect(onPress).toHaveBeenCalled();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('MenuVertexRow: while inserting, shows Inserting points and a Done that ends it instead of Insert after', async () => {
    const onInsertDone = jest.fn();
    await renderWithProviders(
      <MenuVertexRow number={2} title="18S UJ 24250 07313" detail="+0.75 km" selected inserting onPress={jest.fn()} onRemove={jest.fn()} onInsertAfter={jest.fn()} onInsertDone={onInsertDone} />,
    );
    expect(screen.getByText('Inserting points')).toBeTruthy();
    expect(screen.queryByLabelText('Insert after point 2')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Done inserting points'));
    expect(onInsertDone).toHaveBeenCalled();
  });

  it('MenuVertexRow is a plain row with a separator and no box', async () => {
    await renderWithProviders(<MenuVertexRow number={2} title="t" detail="d" onPress={jest.fn()} onRemove={jest.fn()} />);
    const cls = screen.getByTestId('vertex-row-2').props.className as string;
    expect(cls).toContain('border-t');
    expect(cls).not.toContain('rounded-xl');
  });

  it('MenuVertexRow without onRemove has no remove button', async () => {
    await renderWithProviders(<MenuVertexRow number={2} title="t" detail="d" onPress={jest.fn()} />);
    expect(screen.getByLabelText(/^Point 2,/)).toBeTruthy();
    expect(screen.queryByLabelText('Remove point 2')).toBeNull();
  });

  it('MenuVertexRow selected row keeps a visible background', async () => {
    await renderWithProviders(<MenuVertexRow number={2} title="t" detail="d" selected onPress={jest.fn()} />);
    expect(screen.getByLabelText(/^Point 2,/)).toBeSelected();
    expect(screen.getByTestId('vertex-row-2').props.className).toContain('bg-accent-selected');
  });

  it('MenuSection: shows a trailing note on the label row', async () => {
    await renderWithProviders(
      <MenuSection label="Points · 2" trailing="2.03 km total">
        <Text>row</Text>
      </MenuSection>,
    );
    expect(screen.getByText('2.03 km total')).toBeTruthy();
  });

  it('MenuButton: iconOnly hides the text but keeps the label for accessibility', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<MenuButton label="Undo" icon="undo" iconOnly onPress={onPress} />);
    expect(screen.queryByText('Undo')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Undo'));
    expect(onPress).toHaveBeenCalled();
  });

  it('MenuHeader can show an icon-only leading button, labelled for screen readers', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<MenuHeader title="Unit" leading={{ label: 'Close', icon: 'close', iconOnly: true, onPress }} />);
    expect(screen.getByRole('header')).toHaveTextContent('Unit');
    expect(screen.queryByText('Close')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Close'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('MenuTileButton is a labelled button with active and disabled states', async () => {
    const onPress = jest.fn();
    const first = await renderWithProviders(<MenuTileButton label="Ring" icon="radar" onPress={onPress} active />);
    expect(screen.getByRole('button', { name: 'Ring' })).toBeSelected();
    await fireEvent.press(screen.getByRole('button', { name: 'Ring' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    await first.unmount();
    await renderWithProviders(<MenuTileButton label="Ring" icon="radar" onPress={onPress} disabled />);
    expect(screen.getByRole('button', { name: 'Ring' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Ring' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('MenuTileButton danger tone fills while active', async () => {
    await renderWithProviders(<MenuTileButton label="Delete" icon="trash-can-outline" tone="danger" active onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Delete' }).props.className).toContain('bg-danger');
  });

  it('MenuColumns inset pads once; flush MenuSections add no side padding of their own', async () => {
    await renderWithProviders(
      <MenuColumns inset>
        <MenuSection flush label="A"><View /></MenuSection>
        <MenuSection label="B"><View /></MenuSection>
      </MenuColumns>,
    );
    expect(screen.getByTestId('menu-section-A').props.className).not.toContain('px-4');
    expect(screen.getByTestId('menu-section-B').props.className).toContain('px-4');
    expect(screen.getByTestId('menu-section-A').parent?.parent?.props.className).toContain('px-4');
  });

  it('MenuColumns puts each child in an equal column', async () => {
    await renderWithProviders(
      <MenuColumns>
        <View testID="a" />
        <View testID="b" />
      </MenuColumns>,
    );
    expect(screen.getByTestId('a').parent?.props.className).toContain('flex-1');
    expect(screen.getByTestId('b').parent?.props.className).toContain('flex-1');
    expect(screen.getByTestId('a').parent).not.toBe(screen.getByTestId('b').parent);
  });
});
