import { fireEvent, render, screen } from '@testing-library/react-native';
import { ErrorBanner, ErrorState } from './ErrorBanner';
import { MoneyText } from './MoneyText';
import { EmptyState, LoadingState } from './StateViews';

describe('MoneyText', () => {
  it('formats the exact decimal string with the currency symbol', async () => {
    await render(<MoneyText amount="1500.5" currency="DOP" />);
    expect(screen.getByText('RD$ 1,500.50')).toBeTruthy();
  });

  it('prefixes the direction of a movement with a real sign', async () => {
    await render(
      <>
        <MoneyText amount="10" currency="DOP" direction="credit" />
        <MoneyText amount="5" currency="USD" direction="debit" />
      </>,
    );
    expect(screen.getByText('+ RD$ 10.00')).toBeTruthy();
    expect(screen.getByText('− US$ 5.00')).toBeTruthy();
  });

  it('never rounds: a huge amount keeps every digit', async () => {
    await render(<MoneyText amount="9007199254740993.99" currency="DOP" />);
    expect(screen.getByText('RD$ 9,007,199,254,740,993.99')).toBeTruthy();
  });
});

describe('feedback states', () => {
  it('shows an error banner as an alert', async () => {
    await render(<ErrorBanner message="Algo falló." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Algo falló.');
  });

  it('offers a retry next to the error', async () => {
    const onRetry = jest.fn();
    await render(<ErrorState message="No se pudo cargar." onRetry={onRetry} />);

    expect(screen.getByText('No se pudo cargar.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('names the spinner and the empty message', async () => {
    await render(
      <>
        <LoadingState label="Cargando algo" />
        <LoadingState label="Cargando sobre navy" onBrand />
        <EmptyState message="Nada por aquí." />
      </>,
    );
    expect(screen.getByLabelText('Cargando algo')).toBeTruthy();
    expect(screen.getByLabelText('Cargando sobre navy')).toBeTruthy();
    expect(screen.getByText('Nada por aquí.')).toBeTruthy();
  });
});
