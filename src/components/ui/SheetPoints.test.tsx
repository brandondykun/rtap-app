import { fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';

import { SheetConfirm, SheetPoints } from './SheetPoints';

it('shows each point as one line, its **marked** words bold, a danger point in red', async () => {
  await renderWithProviders(
    <SheetPoints
      points={[
        { icon: 'cloud-off-outline', text: '**Stops syncing.** It stays on this device.' },
        { icon: 'alert-outline', tone: 'danger', text: "This can't be undone." },
      ]}
    />,
  );
  expect(screen.getByText('Stops syncing. It stays on this device.')).toBeTruthy();
  expect(screen.getByText('Stops syncing.').props.className).toContain('font-bold');
  expect(screen.getByText("This can't be undone.").props.className).toContain('text-danger');
});

it('SheetConfirm: Not now and the choice side by side; with a second way, they stack', async () => {
  const onCancel = jest.fn();
  const onConfirm = jest.fn();
  const view = await renderWithProviders(
    <SheetConfirm points={[{ icon: 'check', tone: 'good', text: 'Kept.' }]} cancelLabel="Not now" confirm={{ label: 'See plans', tone: 'accent', onPress: onConfirm, arrow: true }} onCancel={onCancel} />,
  );
  expect(screen.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Not now', 'See plans']);
  await fireEvent.press(screen.getByRole('button', { name: 'See plans' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onCancel).toHaveBeenCalledTimes(1);
  view.unmount();

  await renderWithProviders(
    <SheetConfirm
      points={[{ icon: 'check', text: 'Kept.' }]}
      confirm={{ label: 'Keep a copy', tone: 'accent', onPress: jest.fn() }}
      second={{ label: 'Leave without a copy', onPress: jest.fn() }}
      onCancel={jest.fn()}
    />,
  );
  expect(screen.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Keep a copy', 'Leave without a copy', 'Cancel']);
});
