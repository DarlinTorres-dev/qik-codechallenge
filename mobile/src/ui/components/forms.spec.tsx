import { fireEvent, render, screen } from '@testing-library/react-native';
import { SegmentedControl } from './SegmentedControl';
import { TextField } from './TextField';

describe('TextField', () => {
  it('is labelled for assistive technology and reports typing and focus changes', async () => {
    const onChangeText = jest.fn();
    const onFocus = jest.fn();
    const onBlur = jest.fn();
    await render(
      <TextField
        label="Correo"
        onBlur={onBlur}
        onChangeText={onChangeText}
        onFocus={onFocus}
        value=""
      />,
    );

    const input = screen.getByLabelText('Correo');
    await fireEvent(input, 'focus');
    await fireEvent.changeText(input, 'ana@example.com');
    await fireEvent(input, 'blur');

    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onChangeText).toHaveBeenCalledWith('ana@example.com');
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('announces its error as an alert, and shows none when valid', async () => {
    const { rerender } = await render(<TextField label="Correo" value="" />);
    expect(screen.queryByRole('alert')).toBeNull();

    await rerender(<TextField error="Ingresa un correo." label="Correo" value="" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Ingresa un correo.');
  });
});

describe('SegmentedControl', () => {
  const options = [
    { value: 'A', label: 'Ahorros' },
    { value: 'B', label: 'Corriente' },
  ] as const;

  it('marks only the current option as selected and reports the one tapped', async () => {
    const onChange = jest.fn();
    await render(<SegmentedControl label="Tipo" onChange={onChange} options={options} value="A" />);

    expect(screen.getByRole('radio', { name: 'Ahorros' }).props.accessibilityState).toEqual({
      selected: true,
    });
    expect(screen.getByRole('radio', { name: 'Corriente' }).props.accessibilityState).toEqual({
      selected: false,
    });

    await fireEvent.press(screen.getByRole('radio', { name: 'Corriente' }));
    expect(onChange).toHaveBeenCalledWith('B');
  });
});
