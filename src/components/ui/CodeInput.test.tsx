import { fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { TextInput } from 'react-native';

import { renderWithProviders } from '@/test-utils/render';

import { CodeInput } from './CodeInput';

/** CodeInput is controlled: this holds its value, as a screen would, and reports each change. */
function Harness({ onChange, error }: { onChange?: (code: string) => void; error?: string }) {
  const [code, setCode] = useState('');
  return (
    <CodeInput
      value={code}
      onChange={(next) => {
        setCode(next);
        onChange?.(next);
      }}
      error={error}
    />
  );
}

// The boxes are hidden from screen readers (the field reads the code), so the queries include hidden elements.
const boxText = (i: number) => screen.getByTestId(`code-box-${i}`, { includeHiddenElements: true });

describe('CodeInput', () => {
  it('shows each typed digit in its own box and focuses the next empty box', async () => {
    await renderWithProviders(<Harness />);
    const input = screen.getByLabelText('Code');
    await fireEvent(input, 'focus');
    await fireEvent.changeText(input, '481');
    expect(boxText(0)).toHaveTextContent('4');
    expect(boxText(1)).toHaveTextContent('8');
    expect(boxText(2)).toHaveTextContent('1');
    expect(boxText(3)).toHaveTextContent('');
    expect(boxText(3).props.className).toContain('border-accent');
    for (const i of [0, 1, 2, 4, 5]) expect(boxText(i).props.className).not.toContain('border-accent');
  });

  it('focuses the field from a tap anywhere on the boxes (they grow taller than the field with large text)', async () => {
    const focus = jest.spyOn(TextInput.prototype, 'focus');
    try {
      await renderWithProviders(<Harness />);
      focus.mockClear();
      await fireEvent.press(screen.getByTestId('code-row'));
      expect(focus.mock.contexts.map((c) => (c as { props: { accessibilityLabel?: string } }).props.accessibilityLabel)).toEqual(['Code']);
    } finally {
      focus.mockRestore();
    }
  });

  it('shows no box focused while the field is not', async () => {
    await renderWithProviders(<Harness />);
    for (let i = 0; i < 6; i++) expect(boxText(i).props.className).not.toContain('border-accent');
  });

  it('fills all six boxes from a paste and reports the whole code', async () => {
    const onChange = jest.fn();
    await renderWithProviders(<Harness onChange={onChange} />);
    await fireEvent.changeText(screen.getByLabelText('Code'), '481902');
    expect(onChange).toHaveBeenLastCalledWith('481902');
    '481902'.split('').forEach((digit, i) => expect(boxText(i)).toHaveTextContent(digit));
  });

  it('keeps only digits, and no more than six', async () => {
    const onChange = jest.fn();
    await renderWithProviders(<Harness onChange={onChange} />);
    const input = screen.getByLabelText('Code');
    await fireEvent.changeText(input, '4a8 b');
    expect(onChange).toHaveBeenLastCalledWith('48');
    await fireEvent.changeText(input, '481-902-77');
    expect(onChange).toHaveBeenLastCalledWith('481902');
  });

  it('asks the device for its one-time-code autofill, on a number pad', async () => {
    await renderWithProviders(<Harness />);
    const input = screen.getByLabelText('Code');
    expect(input.props.textContentType).toBe('oneTimeCode');
    expect(input.props.autoComplete).toBe('one-time-code');
    expect(input.props.keyboardType).toBe('number-pad');
  });

  it('shows its error in red and outlines the boxes in red', async () => {
    await renderWithProviders(<Harness error="That code is wrong." />);
    expect(screen.getByText('That code is wrong.').props.className).toContain('text-danger');
    expect(boxText(0).props.className).toContain('border-danger');
  });

  it('letters: capitals, a pasted code with its dash and spaces fills every box, and the dash is drawn after four', async () => {
    const onChange = jest.fn();
    await renderWithProviders(<CodeInput kind="letters" length={8} group={4} label="Mission code" value="" onChange={onChange} />);
    await fireEvent.changeText(screen.getByLabelText('Mission code'), ' k7mq-4xrt ');
    expect(onChange).toHaveBeenLastCalledWith('K7MQ4XRT');
    await fireEvent.changeText(screen.getByLabelText('Mission code'), 'K7MQ4XRT-EXTRA');
    expect(onChange).toHaveBeenLastCalledWith('K7MQ4XRT');
    expect(screen.getAllByTestId('code-dash', { includeHiddenElements: true })).toHaveLength(1);
  });

  it('letters: the cursor stays at the end, so Backspace clears from the end', async () => {
    function Letters() {
      const [code, setCode] = useState('');
      return <CodeInput kind="letters" length={8} group={4} label="Mission code" value={code} onChange={setCode} />;
    }
    await renderWithProviders(<Letters />);
    const input = () => screen.getByLabelText('Mission code');
    await fireEvent.changeText(input(), 'k7m');
    expect(input().props.selection).toEqual({ start: 3, end: 3 });
    // What Backspace at the end leaves: the last box empties.
    await fireEvent.changeText(input(), 'K7');
    expect(boxText(1)).toHaveTextContent('7');
    expect(boxText(2)).toHaveTextContent('');
    expect(input().props.selection).toEqual({ start: 2, end: 2 });
  });

  it('letters: one character to a box', async () => {
    await renderWithProviders(<CodeInput kind="letters" length={8} group={4} label="Mission code" value="K7MQ4" onChange={jest.fn()} />);
    expect(screen.getByTestId('code-box-4', { includeHiddenElements: true })).toHaveTextContent('4');
    expect(screen.getByTestId('code-box-5', { includeHiddenElements: true })).toHaveTextContent('');
  });
});
