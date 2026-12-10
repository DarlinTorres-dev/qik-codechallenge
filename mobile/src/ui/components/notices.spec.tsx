import { fireEvent, render, screen } from '@testing-library/react-native';
import { OfflineBanner } from './OfflineBanner';
import { StaleNotice } from './StaleNotice';

describe('OfflineBanner', () => {
  it('says the connection to the server failed and that the data may be out of date', async () => {
    await render(<OfflineBanner onRetry={jest.fn()} />);

    expect(
      screen.getByText('Sin conexión con el servidor. Los datos mostrados pueden no estar al día.'),
    ).toBeTruthy();
  });

  it('announces itself as an alert, and keeps its button reachable on its own', async () => {
    await render(<OfflineBanner onRetry={jest.fn()} />);

    const message = screen.getByText(/Sin conexión con el servidor/);
    expect(message.parent?.props.accessibilityRole).toBe('alert');
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });

  it('retries on press', async () => {
    const onRetry = jest.fn();
    await render(<OfflineBanner onRetry={onRetry} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('does not accept a press while a retry is in progress', async () => {
    const onRetry = jest.fn();
    await render(<OfflineBanner onRetry={onRetry} retrying />);

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(onRetry).not.toHaveBeenCalled();
  });
});

describe('StaleNotice', () => {
  it('says the figures on screen are the last received and may be out of date', async () => {
    await render(<StaleNotice onRetry={jest.fn()} />);

    expect(
      screen.getByText('No se pudo actualizar. Los datos mostrados pueden no estar al día.'),
    ).toBeTruthy();
  });

  it('announces itself as an alert, and keeps its button reachable on its own', async () => {
    await render(<StaleNotice onRetry={jest.fn()} />);

    expect(screen.getByText(/No se pudo actualizar/).parent?.props.accessibilityRole).toBe('alert');
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });

  it('retries on press', async () => {
    const onRetry = jest.fn();
    await render(<StaleNotice onRetry={onRetry} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
