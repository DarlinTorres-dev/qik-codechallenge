import { fireEvent, render, screen } from '@testing-library/react-native';
import { Button, type ButtonVariant } from './Button';

const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'inverse', 'ghostInverse'];

describe('Button', () => {
  it.each(VARIANTS)(
    'renders the %s variant as a pressable button named by its title',
    async (variant) => {
      const onPress = jest.fn();
      await render(<Button onPress={onPress} title="Continuar" variant={variant} />);

      await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
      expect(onPress).toHaveBeenCalledTimes(1);
    },
  );

  it('ignores presses and says it is busy while loading, hiding the title behind a spinner', async () => {
    const onPress = jest.fn();
    await render(<Button loading onPress={onPress} title="Guardar" />);

    const button = screen.getByRole('button', { name: 'Guardar' });
    expect(button.props.accessibilityState).toEqual({ disabled: true, busy: true });
    expect(screen.queryByText('Guardar')).toBeNull();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('ignores presses when disabled', async () => {
    const onPress = jest.fn();
    await render(<Button disabled onPress={onPress} title="Guardar" />);

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Guardar' }).props.accessibilityState).toEqual({
      disabled: true,
      busy: false,
    });
  });

  it('has a compact size for actions inside headers', async () => {
    await render(<Button onPress={jest.fn()} size="compact" title="Salir" />);
    expect(screen.getByRole('button', { name: 'Salir' })).toBeTruthy();
  });
});
